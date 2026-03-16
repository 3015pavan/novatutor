import asyncio
import logging
import os
import tempfile
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.dependencies import get_supabase
from app.models import VideoRequest, VideoResponse
from app.websocket import manager
from services.nova_reel import build_visual_prompt, generate_scene_loop_sync
from services.video_engine import render_video_sync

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


@router.post("/render-video", response_model=VideoResponse)
async def render_video(
    req: VideoRequest,
    supabase: Client = Depends(get_supabase),
):
    """Render final MP4 video from script + audio clips."""
    lesson_id = req.lesson_id
    client_id = req.client_id

    try:
        # Fetch lesson data
        await manager.send_progress(client_id, "rendering", "Loading lesson data...", 72)
        result = await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .select("script_data, audio_paths, status")
            .eq("id", lesson_id)
            .single()
            .execute()
        )
        lesson = result.data
        if not lesson or not lesson.get("script_data"):
            await manager.send_error(client_id, "rendering", "No script data found")
            return {"error": "No script data found"}

        script_data = lesson["script_data"]
        scenes = script_data.get("scenes", [])
        audio_urls = lesson.get("audio_paths") or []

        # Update status
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({"status": "rendering"})
            .eq("id", lesson_id)
            .execute()
        )

        # Download audio files to temp directory
        audio_dir = None
        audio_files = []
        if audio_urls:
            audio_dir = tempfile.mkdtemp(prefix="novax_audio_")
            await manager.send_progress(client_id, "rendering", "Downloading audio files...", 74)

            for i, url in enumerate(audio_urls):
                try:
                    # Extract storage path from public URL
                    # URL format: .../storage/v1/object/public/audio/{lesson_id}/scene_{n}.wav
                    path_parts = url.split("/audio/")
                    if len(path_parts) > 1:
                        storage_path = path_parts[-1]
                    else:
                        storage_path = f"{lesson_id}/scene_{i+1}.wav"

                    data = await asyncio.to_thread(
                        lambda sp=storage_path: supabase.storage.from_("audio").download(sp)
                    )
                    ext = "wav" if storage_path.endswith(".wav") else "mp3"
                    filename = f"scene_{i+1}.{ext}"
                    filepath = os.path.join(audio_dir, filename)
                    with open(filepath, "wb") as f:
                        f.write(data)
                    audio_files.append(filename)
                except Exception as e:
                    logger.warning("Failed to download audio %d: %s", i + 1, e)

        visual_dir = None
        visual_files = [""] * len(scenes)
        for index, scene in enumerate(scenes):
            visual_url = scene.get("visual_video_url")
            if not visual_url:
                continue

            if visual_dir is None:
                visual_dir = tempfile.mkdtemp(prefix="novax_visuals_")
            try:
                storage_path = visual_url.split("/video/")[-1]
                data = await asyncio.to_thread(
                    lambda sp=storage_path: supabase.storage.from_("video").download(sp)
                )
                filename = f"scene_{index + 1}.mp4"
                filepath = os.path.join(visual_dir, filename)
                with open(filepath, "wb") as handle:
                    handle.write(data)
                visual_files[index] = filename
            except Exception as exc:
                logger.warning("Failed to download visual loop %d: %s", index + 1, exc)

        # Since render_video_sync is blocking, we use a simpler callback
        await manager.send_progress(client_id, "rendering", "Rendering video (this may take a moment)...", 78)

        video_bytes, duration = await asyncio.to_thread(
            render_video_sync, scenes, audio_dir, audio_files, visual_dir, visual_files
        )

        await manager.send_progress(client_id, "rendering", "Uploading video...", 88)

        # Upload to Supabase Storage
        video_storage_path = f"{lesson_id}/lesson.mp4"
        await asyncio.to_thread(
            lambda: _replace_storage_object(
                supabase,
                "video",
                video_storage_path,
                video_bytes,
                {"content-type": "video/mp4"},
            )
        )

        video_url = supabase.storage.from_("video").get_public_url(video_storage_path)

        # Update lesson
        await manager.send_progress(client_id, "rendered", "Video ready!", 90)
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({
                "video_path": video_url,
                "video_duration": duration,
                "status": "rendered",
            })
            .eq("id", lesson_id)
            .execute()
        )

        # Clean up temp directory
        if audio_dir:
            try:
                import shutil
                shutil.rmtree(audio_dir, ignore_errors=True)
            except Exception:
                pass
        if visual_dir:
            try:
                import shutil
                shutil.rmtree(visual_dir, ignore_errors=True)
            except Exception:
                pass

        logger.info("Video rendered for lesson %s: %.1fs, %d bytes", lesson_id, duration, len(video_bytes))
        return VideoResponse(
            lesson_id=lesson_id,
            video_path=video_url,
            video_duration=duration,
        )

    except Exception as e:
        if isinstance(e, HTTPException):
            raise
        logger.exception("Video rendering failed for lesson %s", lesson_id)
        await manager.send_error(client_id, "rendering", f"Video rendering failed: {e}")
        try:
            await asyncio.to_thread(
                lambda: supabase.table("lessons")
                .update({
                    "status": "failed",
                    "error_message": str(e),
                    "error_stage": "rendering",
                })
                .eq("id", lesson_id)
                .execute()
            )
        except Exception:
            logger.exception("Failed to update lesson status")
        raise HTTPException(status_code=500, detail=str(e)) from e


@router.post("/generate-visuals")
async def generate_visuals(
    req: VideoRequest,
    supabase: Client = Depends(get_supabase),
):
    lesson_id = req.lesson_id
    client_id = req.client_id

    try:
        await manager.send_progress(client_id, "rendering", "Preparing concept loops...", 43)
        result = await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .select("script_data")
            .eq("id", lesson_id)
            .single()
            .execute()
        )
        lesson = result.data
        if not lesson or not lesson.get("script_data"):
            await manager.send_error(client_id, "rendering", "No script data found")
            raise HTTPException(status_code=404, detail="No script data found")

        script_data = lesson["script_data"]
        scenes = script_data.get("scenes", [])
        total = max(len(scenes), 1)

        for index, scene in enumerate(scenes, start=1):
            concept_name = scene.get("concept_name") or scene.get("heading") or f"Scene {index}"
            prompt = build_visual_prompt(scene)
            pct = 44 + int((index / total) * 16)
            await manager.send_progress(
                client_id,
                "rendering",
                f"Generating cinematic loop for {concept_name}...",
                pct,
            )

            scene["visual_prompt"] = prompt
            payload, generator_mode = await asyncio.to_thread(generate_scene_loop_sync, scene)
            storage_path = f"{lesson_id}/loops/scene_{index}.mp4"
            await asyncio.to_thread(
                lambda sp=storage_path, data=payload: _replace_storage_object(
                    supabase,
                    "video",
                    sp,
                    data,
                    {"content-type": "video/mp4"},
                )
            )
            scene["visual_video_url"] = supabase.storage.from_("video").get_public_url(storage_path)
            scene["visual_generator"] = generator_mode

        script_data["scenes"] = scenes
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({"script_data": script_data})
            .eq("id", lesson_id)
            .execute()
        )
        await manager.send_progress(client_id, "rendering", "Concept loops ready", 60)
        return {"lesson_id": lesson_id, "scenes": scenes}
    except Exception as e:
        logger.exception("Visual loop generation failed for lesson %s", lesson_id)
        await manager.send_error(client_id, "rendering", f"Visual loop generation failed: {e}")
        return {"error": str(e)}
