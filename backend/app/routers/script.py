import asyncio
import logging
import time

from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.dependencies import get_supabase
from app.models import (
    LessonStateResponse,
    ScriptRequest,
    ScriptResponse,
    ScriptUpdateRequest,
    ScriptUpdateResponse,
)
from app.websocket import manager
from app.config import get_settings
from services.nova_pro import generate_script_sync

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/lessons/{lesson_id}", response_model=LessonStateResponse)
async def get_lesson_state(
    lesson_id: str,
    supabase: Client = Depends(get_supabase),
):
    """Return the stored lesson pipeline state for frontend resync."""
    result = await asyncio.to_thread(
        lambda: supabase.table("lessons")
        .select("id, status, script_data, audio_paths, video_path, video_duration")
        .eq("id", lesson_id)
        .single()
        .execute()
    )
    lesson = result.data or {}
    return LessonStateResponse(
        lesson_id=lesson.get("id", lesson_id),
        status=lesson.get("status", "queued"),
        script_data=lesson.get("script_data"),
        audio_paths=lesson.get("audio_paths"),
        video_path=lesson.get("video_path"),
        video_duration=lesson.get("video_duration"),
    )


@router.post("/generate-script", response_model=ScriptResponse)
async def generate_script(
    req: ScriptRequest,
    supabase: Client = Depends(get_supabase),
):
    """Generate a lesson script from extracted PDF text using Nova Pro."""
    lesson_id = req.lesson_id
    client_id = req.client_id

    try:
        settings = get_settings()
        # Fetch lesson and extracted text
        await manager.send_progress(client_id, "scripting", "Fetching lesson data...", 25)
        result = await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .select("extracted_text, status")
            .eq("id", lesson_id)
            .single()
            .execute()
        )
        lesson = result.data
        if not lesson or not lesson.get("extracted_text"):
            await manager.send_error(client_id, "scripting", "No extracted text found for this lesson")
            return {"error": "No extracted text found"}

        # Update status
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({"status": "scripting"})
            .eq("id", lesson_id)
            .execute()
        )

        # Generate script with Nova Pro
        mode_label = "Deep Reasoning" if req.deep_reasoning else "Standard"
        await manager.send_progress(
            client_id,
            "scripting",
            f"Nova Pro is drafting your lesson in {mode_label} mode ({settings.bedrock_mode})...",
            30,
        )
        start_time = time.time()

        script_data = await asyncio.to_thread(
            generate_script_sync, lesson["extracted_text"], req.deep_reasoning
        )

        processing_time = time.time() - start_time
        await manager.send_progress(
            client_id, "scripting",
            f"Script generated in {processing_time:.1f}s ({len(script_data.scenes)} scenes)", 38
        )
        if script_data.reasoning_trace:
            await manager.send_progress(
                client_id,
                "scripting",
                "Reasoning trace captured for pipeline review",
                39,
            )
            for step_number, step in enumerate(script_data.reasoning_trace, start=1):
                await manager.send_progress(
                    client_id,
                    "reasoning",
                    f"Trace {step_number}: {step}",
                    39,
                )

        # Store script in database
        await manager.send_progress(client_id, "scripted", "Saving script...", 40)
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({
                "script_data": script_data.model_dump(),
                "processing_time": processing_time,
                "status": "scripted",
            })
            .eq("id", lesson_id)
            .execute()
        )

        logger.info("Script generated for lesson %s in %.1fs", lesson_id, processing_time)
        return ScriptResponse(
            lesson_id=lesson_id,
            script=script_data,
            processing_time=processing_time,
        )

    except Exception as e:
        if isinstance(e, HTTPException):
            raise
        logger.exception("Script generation failed for lesson %s", lesson_id)
        await manager.send_error(client_id, "scripting", f"Script generation failed: {e}")
        try:
            await asyncio.to_thread(
                lambda: supabase.table("lessons")
                .update({
                    "status": "failed",
                    "error_message": str(e),
                    "error_stage": "scripting",
                })
                .eq("id", lesson_id)
                .execute()
            )
        except Exception:
            logger.exception("Failed to update lesson status")
        raise HTTPException(status_code=500, detail=str(e)) from e


@router.put("/update-script", response_model=ScriptUpdateResponse)
async def update_script(
    req: ScriptUpdateRequest,
    supabase: Client = Depends(get_supabase),
):
    """Persist an edited script and clear downstream generated assets."""
    lesson_id = req.lesson_id
    client_id = req.client_id

    try:
        await manager.send_progress(client_id, "scripting", "Saving script edits...", 41)
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({
                "script_data": req.script.model_dump(),
                "audio_paths": None,
                "video_path": None,
                "video_duration": None,
                "status": "scripted",
                "error_message": None,
                "error_stage": None,
            })
            .eq("id", lesson_id)
            .execute()
        )
        await manager.send_progress(client_id, "scripted", "Script edits saved", 42)

        logger.info("Script updated for lesson %s", lesson_id)
        return ScriptUpdateResponse(lesson_id=lesson_id, script=req.script)
    except Exception as e:
        logger.exception("Script update failed for lesson %s", lesson_id)
        await manager.send_error(client_id, "scripting", f"Script save failed: {e}")
        return {"error": str(e)}
