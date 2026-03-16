import asyncio
import json
import logging

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from postgrest.exceptions import APIError
from supabase import Client

from app.config import get_settings
from app.dependencies import get_supabase
from app.models import (
    ChatRequest, ChatResponse,
    QuizRequest, QuizData, QuizSubmission, QuizResult,
    LiveSessionRequest, LiveSessionResponse,
    RealWorldContextRequest, RealWorldContextResponse,
    VisualAnalysisRequest, VisualAnalysisResponse,
)
from app.websocket import manager
from services.bedrock_runtime import (
    format_bedrock_error,
    get_bedrock_runtime_client,
    log_bedrock_payload,
)
from services.nova_embeddings import ensure_multimodal_index, retrieve_multimodal_context
from services.lesson_tools import extract_page_hint, render_pdf_page_to_png
from services.nova_pro import _strip_markdown_fences
from services.real_world_context import fetch_real_world_context

logger = logging.getLogger(__name__)
router = APIRouter()

QUIZ_SYSTEM_PROMPT = """You are an expert quiz generator. Given a lesson script, create exactly 5 multiple-choice questions that test understanding of the key concepts.

Output ONLY a valid JSON object with this structure:
{
  "questions": [
    {
      "question": "...",
      "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
      "correct_index": 0,
      "explanation": "..."
    }
  ]
}

Rules:
- Each question must have exactly 4 options
- correct_index is 0-based (0=A, 1=B, 2=C, 3=D)
- Questions should cover different aspects of the material
- Include a brief explanation for the correct answer
- Output ONLY valid JSON, no markdown formatting"""

CHAT_SYSTEM_PROMPT = """You are NovaTutor, an AI teaching assistant. You have access to the lesson content below. Answer student questions clearly and concisely based on this material. If the question is outside the lesson scope, politely redirect to the lesson topics.

Be encouraging, use simple language, and give examples where helpful. Keep responses under 200 words."""

VISUAL_SYSTEM_PROMPT = """You are a multimodal study assistant. Explain the referenced diagram or chart using the page context provided.

Focus on what the visual is likely showing, how to read it, and the key takeaway for a student. Keep the answer under 180 words."""


def _call_nova_pro(system_prompt: str, user_message: str) -> str:
    """Call Nova Pro and return the raw text response. Sync."""
    settings = get_settings()
    client = get_bedrock_runtime_client()

    payload = {
        "modelId": settings.nova_pro_model_id,
        "system": [{"text": system_prompt}],
        "messages": [{"role": "user", "content": [{"text": user_message}]}],
        "inferenceConfig": {"maxTokens": 2048, "temperature": 0.4},
    }
    log_bedrock_payload("Nova Pro tutor converse", payload)
    try:
        response_body = client.converse(**payload)
    except Exception as exc:
        raise RuntimeError(
            format_bedrock_error(exc, model_id=settings.nova_pro_model_id, operation="converse")
        ) from exc
    try:
        return response_body["output"]["message"]["content"][0]["text"]
    except (KeyError, IndexError):
        raise ValueError(f"Cannot parse Bedrock response: {json.dumps(response_body)[:500]}")


async def _get_lesson_context(lesson_id: str, supabase: Client) -> tuple[str, dict]:
    result = await asyncio.to_thread(
        lambda: supabase.table("lessons")
        .select("extracted_text, script_data")
        .eq("id", lesson_id)
        .single()
        .execute()
    )
    lesson = result.data or {}
    context_parts = []
    if lesson.get("extracted_text"):
        context_parts.append(f"Lesson content:\n{lesson['extracted_text'][:8000]}")
    if lesson.get("script_data"):
        scenes = lesson["script_data"].get("scenes", [])
        script_summary = "\n".join(
            f"- {s['heading']}: {s['narration'][:200]}" for s in scenes
        )
        context_parts.append(f"Lesson script:\n{script_summary}")
    return "\n\n".join(context_parts), lesson


def _derive_topic_source(lesson: dict) -> str:
    filename = (lesson.get("filename") or "").replace(".pdf", "").replace("_", " ").replace("-", " ")
    scenes = (lesson.get("script_data") or {}).get("scenes", [])
    extracted_text = lesson.get("extracted_text") or ""
    candidates = []
    if scenes:
        first_scene = scenes[0]
        candidates.extend(
            filter(
                None,
                [
                    first_scene.get("concept_name"),
                    first_scene.get("heading"),
                    first_scene.get("narration"),
                ],
            )
        )
    if extracted_text:
        candidates.append(" ".join(extracted_text.split()[:24]))
    if filename:
        candidates.append(filename)
    for candidate in candidates:
        cleaned = " ".join(str(candidate).split()).strip()
        if cleaned and not cleaned.lower().startswith("lesson focus") and len(cleaned) > 8:
            return cleaned[:120]
    return "education technology"


@router.post("/generate-quiz")
async def generate_quiz(
    req: QuizRequest,
    supabase: Client = Depends(get_supabase),
):
    """Generate a quiz from the lesson script using Nova Pro."""
    lesson_id = req.lesson_id
    client_id = req.client_id

    try:
        await manager.send_progress(client_id, "quizzing", "Loading lesson script...", 92)

        result = await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .select("script_data")
            .eq("id", lesson_id)
            .single()
            .execute()
        )
        lesson = result.data
        if not lesson or not lesson.get("script_data"):
            await manager.send_error(client_id, "quizzing", "No script data found")
            return {"error": "No script data found"}

        # Build a text summary of the script for quiz generation
        scenes = lesson["script_data"].get("scenes", [])
        script_text = "\n\n".join(
            f"Scene {s['scene']}: {s['heading']}\n{s['narration']}"
            for s in scenes
        )

        await manager.send_progress(client_id, "quizzing", "Nova Pro is generating quiz questions...", 94)

        raw = await asyncio.to_thread(
            _call_nova_pro, QUIZ_SYSTEM_PROMPT, f"Generate a quiz for this lesson:\n\n{script_text}"
        )
        cleaned = _strip_markdown_fences(raw)
        quiz_raw = json.loads(cleaned)

        # Handle both {"questions": [...]} and [...] formats
        if isinstance(quiz_raw, list):
            quiz_raw = {"questions": quiz_raw}

        quiz_data = QuizData(**quiz_raw)

        # Store in database
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({"quiz_data": quiz_data.model_dump(), "status": "completed"})
            .eq("id", lesson_id)
            .execute()
        )

        await manager.send_progress(client_id, "completed", "Quiz ready! Lesson complete!", 100)
        logger.info("Generated quiz with %d questions for lesson %s", len(quiz_data.questions), lesson_id)
        return quiz_data.model_dump()

    except Exception as e:
        logger.exception("Quiz generation failed for lesson %s", lesson_id)
        await manager.send_error(client_id, "quizzing", f"Quiz generation failed: {e}")
        return {"error": str(e)}


@router.post("/submit-quiz", response_model=QuizResult)
async def submit_quiz(
    submission: QuizSubmission,
    supabase: Client = Depends(get_supabase),
):
    """Grade a quiz submission."""
    lesson_id = submission.lesson_id

    result = await asyncio.to_thread(
        lambda: supabase.table("lessons")
        .select("quiz_data")
        .eq("id", lesson_id)
        .single()
        .execute()
    )
    lesson = result.data
    if not lesson or not lesson.get("quiz_data"):
        return {"error": "No quiz data found"}

    questions = lesson["quiz_data"]["questions"]
    details = []
    score = 0

    for i, q in enumerate(questions):
        user_answer = submission.answers.get(str(i))
        correct = q["correct_index"]
        is_correct = user_answer == correct
        if is_correct:
            score += 1
        details.append({
            "question": q["question"],
            "your_answer": user_answer,
            "correct_answer": correct,
            "is_correct": is_correct,
            "explanation": q.get("explanation", ""),
        })

    total = len(questions)

    # Store result
    await asyncio.to_thread(
        lambda: supabase.table("quiz_results")
        .insert({
            "lesson_id": lesson_id,
            "answers": submission.answers,
            "score": score,
            "total": total,
        })
        .execute()
    )

    return QuizResult(score=score, total=total, details=details)


@router.post("/chat", response_model=ChatResponse)
async def chat_with_tutor(
    req: ChatRequest,
    supabase: Client = Depends(get_supabase),
):
    """Chat with the AI tutor about the lesson content."""
    lesson_id = req.lesson_id

    context, lesson = await _get_lesson_context(lesson_id, supabase)
    if not lesson:
        return ChatResponse(reply="I couldn't find the lesson data. Please try again.")
    full_system = f"{CHAT_SYSTEM_PROMPT}\n\n{context}"

    # Get chat history for this lesson
    history_result = await asyncio.to_thread(
        lambda: supabase.table("chat_history")
        .select("role, content")
        .eq("lesson_id", lesson_id)
        .order("created_at")
        .limit(10)
        .execute()
    )
    history = history_result.data or []

    # Build conversation context
    user_msg = req.message
    if history:
        history_text = "\n".join(f"{h['role']}: {h['content']}" for h in history[-6:])
        user_msg = f"Previous conversation:\n{history_text}\n\nStudent's new question: {req.message}"
    if req.page_hint:
        user_msg = f"Focus on page {req.page_hint}.\n\n{user_msg}"

    # Call Nova Pro
    reply = await asyncio.to_thread(_call_nova_pro, full_system, user_msg)

    # Store both messages in chat history
    await asyncio.to_thread(
        lambda: supabase.table("chat_history")
        .insert([
            {"lesson_id": lesson_id, "role": "user", "content": req.message},
            {"lesson_id": lesson_id, "role": "assistant", "content": reply},
        ])
        .execute()
    )

    return ChatResponse(reply=reply)


@router.websocket("/live-tutor/{lesson_id}/{client_id}")
async def live_tutor(
    websocket: WebSocket,
    lesson_id: str,
    client_id: str,
    supabase: Client = Depends(get_supabase),
):
    await websocket.accept()
    try:
        context, lesson = await _get_lesson_context(lesson_id, supabase)
        if not lesson:
            await websocket.send_text(json.dumps({"type": "error", "message": "Lesson not found"}))
            await websocket.close()
            return

        full_system = f"{CHAT_SYSTEM_PROMPT}\n\n{context}"
        await websocket.send_text(
            json.dumps(
                {
                    "type": "ready",
                    "session_mode": "live-tutor",
                    "voice_activity_detection": "high",
                }
            )
        )

        while True:
            raw = await websocket.receive_text()
            payload = json.loads(raw)
            if payload.get("type") != "utterance":
                continue

            user_text = (payload.get("text") or "").strip()
            if not user_text:
                continue

            reply = await asyncio.to_thread(_call_nova_pro, full_system, user_text)
            for chunk in [reply[i:i + 120] for i in range(0, len(reply), 120)]:
                await websocket.send_text(json.dumps({"type": "assistant_chunk", "text": chunk}))
                await asyncio.sleep(0.02)
            await websocket.send_text(json.dumps({"type": "assistant_done", "text": reply}))
            await asyncio.to_thread(
                lambda: supabase.table("chat_history")
                .insert([
                    {"lesson_id": lesson_id, "role": "user", "content": user_text},
                    {"lesson_id": lesson_id, "role": "assistant", "content": reply},
                ])
                .execute()
            )
            await manager.send_progress(client_id, "live", "Tutor responded to live interruption", 96)
    except WebSocketDisconnect:
        logger.info("Live tutor websocket disconnected for lesson %s", lesson_id)
    except Exception as exc:
        logger.exception("Live tutor websocket failed for lesson %s", lesson_id)
        try:
            await websocket.send_text(json.dumps({"type": "error", "message": str(exc)}))
        except Exception:
            pass


@router.post("/analyze-visual", response_model=VisualAnalysisResponse)
async def analyze_visual(
    req: VisualAnalysisRequest,
    supabase: Client = Depends(get_supabase),
):
    page_hint = extract_page_hint(req.question)
    if req.client_id:
        await manager.send_progress(req.client_id, "analysis", "Analyzing visual diagram for context...", 90)

    result = await asyncio.to_thread(
        lambda: supabase.table("lessons")
        .select("storage_path, extracted_text")
        .eq("id", req.lesson_id)
        .single()
        .execute()
    )
    lesson = result.data or {}
    storage_path = lesson.get("storage_path")
    if not storage_path:
        return VisualAnalysisResponse(reply="I couldn't find the lesson PDF to analyze.")

    pdf_bytes = await asyncio.to_thread(lambda: supabase.storage.from_("pdfs").download(storage_path))
    async def upload_page_image(page_num: int, png_bytes: bytes) -> str:
        image_storage_path = f"{req.lesson_id}/analysis/page_{page_num}.png"
        def _upload():
            try:
                supabase.storage.from_("video").remove([image_storage_path])
            except Exception:
                pass
            supabase.storage.from_("video").upload(
                image_storage_path,
                png_bytes,
                {"content-type": "image/png"},
            )
            return image_storage_path
        return await asyncio.to_thread(_upload)

    try:
        await ensure_multimodal_index(req.lesson_id, pdf_bytes, supabase, upload_page_image)
    except Exception as exc:
        logger.warning("Multimodal index setup failed for lesson %s: %s", req.lesson_id, exc)
    try:
        retrieval = await retrieve_multimodal_context(req.lesson_id, req.question, supabase)
    except Exception as exc:
        logger.warning("Multimodal retrieval failed for lesson %s: %s", req.lesson_id, exc)
        retrieval = {"pages": [], "context_text": "", "image_path": None, "available": False}
    retrieved_pages = retrieval.get("pages") or []
    selected_page = page_hint or (retrieved_pages[0] if retrieved_pages else None)
    if selected_page is None:
        selected_page = 1

    image_url = None
    png_bytes = await asyncio.to_thread(render_pdf_page_to_png, pdf_bytes, selected_page)
    image_storage_path = await upload_page_image(selected_page, png_bytes)
    image_url = supabase.storage.from_("video").get_public_url(image_storage_path)

    fallback_context = (lesson.get("extracted_text") or "")[:4000]
    prompt = (
        f"Student question: {req.question}\n"
        f"Retrieved pages: {retrieved_pages}\n"
        f"Referenced page: {selected_page or 'unspecified'}\n"
        f"Retrieved multimodal context:\n{retrieval.get('context_text', '') or fallback_context}"
    )
    reply = await asyncio.to_thread(_call_nova_pro, VISUAL_SYSTEM_PROMPT, prompt)
    return VisualAnalysisResponse(
        reply=reply,
        page_anchor=selected_page,
        image_url=image_url,
        retrieved_pages=retrieved_pages,
    )


@router.post("/real-world-context", response_model=RealWorldContextResponse)
async def real_world_context(
    req: RealWorldContextRequest,
    supabase: Client = Depends(get_supabase),
):
    if req.client_id:
        await manager.send_progress(req.client_id, "research", "Agent is browsing the web for live examples...", 95)

    result = await asyncio.to_thread(
        lambda: supabase.table("lessons")
        .select("filename, extracted_text, script_data")
        .eq("id", req.lesson_id)
        .single()
        .execute()
    )
    lesson = result.data or {}
    topic_source = _derive_topic_source(lesson)
    bullets, citations, mode = await fetch_real_world_context(topic_source)
    try:
        await asyncio.to_thread(
            lambda: supabase.table("lessons")
            .update({"real_world_context": {"bullets": bullets, "citations": citations, "mode": mode}})
            .eq("id", req.lesson_id)
            .execute()
        )
    except APIError as exc:
        if "real_world_context" not in str(exc):
            raise
        logger.warning("real_world_context column missing in Supabase; skipping lesson persistence")
    return RealWorldContextResponse(bullets=bullets, citations=citations, mode=mode)


@router.post("/live-session", response_model=LiveSessionResponse)
async def live_session(req: LiveSessionRequest):
    return LiveSessionResponse(
        session_mode="live-websocket-tutor",
        voice_activity_detection="high",
        interruptible=True,
        notes=[
            "Frontend microphone mode streams utterances into a dedicated live tutor websocket.",
            "Speech playback is cancelled immediately when the user interrupts.",
        ],
    )
