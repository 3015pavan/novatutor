import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.dependencies import get_supabase
from app.models import VoiceRequest, VoiceResponse
from app.websocket import manager
from services.nova_sonic import synthesize_scene

logger = logging.getLogger(__name__)
router = APIRouter()


def _replace_storage_object(
    supabase: Client,
    bucket: str,
    path: str,
    payload: bytes,
    file_options: dict[str, Any],
):
    """Delete an existing object if present, then upload a fresh copy."""
    try:
        supabase.storage.from_(bucket).remove([path])
    except Exception as exc:
        logger.debug("Storage remove skipped for %s/%s: %s", bucket, path, exc)

    return supabase.storage.from_(bucket).upload(path, payload, file_options)


@router.post("/generate-voice", response_model=VoiceResponse)
async def generate_voice(
    req: VoiceRequest,
    supabase: Client = Depends(get_supabase),
):
    """Synthesize voice audio for each scene in the lesson script."""
    lesson_id = req.lesson_id
    client_id = req.client_id

    try:
        # Fetch script data
        await manager.send_progress(client_id, "voicing", "Loading script data...", 45)
        result = await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .select("script_data, status")
            .eq("id", lesson_id)
            .single()
            .execute()
        )
        lesson = result.data
        if not lesson or not lesson.get("script_data"):
            await manager.send_error(client_id, "voicing", "No script data found")
            raise HTTPException(status_code=404, detail="No script data found")

        script_data = lesson["script_data"]
        scenes = script_data.get("scenes", [])
        if not scenes:
            await manager.send_error(client_id, "voicing", "Script has no scenes")
            raise HTTPException(status_code=400, detail="Script has no scenes")

        # Update status
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({"status": "voicing"})
            .eq("id", lesson_id)
            .execute()
        )

        audio_paths: list[str] = []
        total_scenes = len(scenes)

        for i, scene in enumerate(scenes):
            scene_num = i + 1
            progress_pct = 48 + int((i / total_scenes) * 20)  # 48-68%
            await manager.send_progress(
                client_id, "voicing",
                f"Synthesizing voice for Scene {scene_num}/{total_scenes}...", progress_pct
            )

            narration = scene.get("narration", "")
            if not narration:
                logger.warning("Scene %d has no narration, skipping", scene_num)
                continue

            # Synthesize audio
            audio_bytes, ext = await asyncio.to_thread(synthesize_scene, narration)

            # Upload to Supabase Storage
            storage_path = f"{lesson_id}/scene_{scene_num}.{ext}"
            content_type = "audio/wav" if ext == "wav" else "audio/mpeg"

            await asyncio.to_thread(
                lambda path=storage_path, data=audio_bytes, ct=content_type: _replace_storage_object(
                    supabase,
                    "audio",
                    path,
                    data,
                    {"content-type": ct},
                )
            )

            # Get public URL
            public_url = supabase.storage.from_("audio").get_public_url(storage_path)
            audio_paths.append(public_url)

            await manager.send_progress(
                client_id, "voicing",
                f"Scene {scene_num} audio ready ({len(audio_bytes):,} bytes)", progress_pct + 2
            )

        # Update lesson with audio paths
        await manager.send_progress(client_id, "voiced", "All audio generated!", 70)
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({
                "audio_paths": audio_paths,
                "status": "voiced",
            })
            .eq("id", lesson_id)
            .execute()
        )

        logger.info("Generated %d audio clips for lesson %s", len(audio_paths), lesson_id)
        return VoiceResponse(lesson_id=lesson_id, audio_paths=audio_paths)

    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Voice generation failed for lesson %s", lesson_id)
        await manager.send_error(client_id, "voicing", f"Voice generation failed: {e}")
        try:
            await asyncio.to_thread(
                lambda: supabase.table("lessons")
                .update({
                    "status": "failed",
                    "error_message": str(e),
                    "error_stage": "voicing",
                })
                .eq("id", lesson_id)
                .execute()
            )
        except Exception:
            logger.exception("Failed to update lesson status")
        raise HTTPException(status_code=502, detail=str(e)) from e
