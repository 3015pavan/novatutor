import asyncio
import logging
import uuid

from fastapi import APIRouter, Depends, Form, UploadFile, File
from supabase import Client

from app.dependencies import get_supabase
from app.websocket import manager
from services.nova_embeddings import ensure_multimodal_index
from services.pdf_processor import extract_text_from_bytes

logger = logging.getLogger(__name__)
router = APIRouter()

MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB


@router.post("/ingest")
async def ingest_pdf(
    file: UploadFile = File(...),
    client_id: str = Form(...),
    supabase: Client = Depends(get_supabase),
):
    """Upload PDF, store in Supabase, extract text, and index in lessons table."""

    # Validate file type
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        await manager.send_error(client_id, "upload", "Only PDF files are accepted")
        return {"error": "Only PDF files are accepted"}

    # Read file content
    content = await file.read()
    if len(content) > MAX_FILE_SIZE:
        await manager.send_error(client_id, "upload", f"File too large (max {MAX_FILE_SIZE // (1024*1024)}MB)")
        return {"error": "File too large"}

    lesson_id = str(uuid.uuid4())
    filename = file.filename

    try:
        # Step 1: Create lesson record
        await manager.send_progress(client_id, "uploading", "Creating lesson record...", 5)
        await asyncio.to_thread(
            lambda: supabase.table("lessons").insert({
                "id": lesson_id,
                "filename": filename,
                "status": "uploading",
                "file_size": len(content),
            }).execute()
        )

        # Step 2: Upload to Supabase Storage
        await manager.send_progress(client_id, "uploading", "Uploading PDF to cloud storage...", 10)
        storage_path = f"{lesson_id}/{filename}"
        await asyncio.to_thread(
            lambda: supabase.storage.from_("pdfs").upload(
                storage_path, content, {"content-type": "application/pdf"}
            )
        )

        # Step 3: Update lesson with storage path
        await asyncio.to_thread(
            lambda: supabase.table("lessons").update({
                "storage_path": storage_path,
                "status": "uploaded",
            }).eq("id", lesson_id).execute()
        )
        await manager.send_progress(client_id, "uploaded", "PDF secured in cloud storage", 13)

        # Step 4: Extract text from PDF
        await manager.send_progress(client_id, "extracting", "Extracting text from PDF...", 15)
        extracted_text, page_count = await asyncio.to_thread(
            extract_text_from_bytes, content
        )

        # Step 5: Store extracted text
        await asyncio.to_thread(
            lambda: supabase.table("lessons").update({
                "extracted_text": extracted_text,
                "page_count": page_count,
                "status": "extracted",
            }).eq("id", lesson_id).execute()
        )
        await manager.send_progress(
            client_id, "extracted",
            f"Extracted {len(extracted_text):,} chars from {page_count} pages", 20
        )

        async def upload_page_image(page_num: int, png_bytes: bytes) -> str:
            storage_path = f"{lesson_id}/pages/page_{page_num}.png"
            def _upload():
                try:
                    supabase.storage.from_("video").remove([storage_path])
                except Exception:
                    pass
                supabase.storage.from_("video").upload(
                    storage_path,
                    png_bytes,
                    {"content-type": "image/png"},
                )
                return storage_path
            return await asyncio.to_thread(_upload)

        try:
            await manager.send_progress(client_id, "extracting", "Indexing text and diagrams for multimodal search...", 22)
            await ensure_multimodal_index(lesson_id, content, supabase, upload_page_image)
            await manager.send_progress(client_id, "extracted", "Multimodal lesson index ready", 24)
        except Exception as index_exc:
            logger.warning("Multimodal indexing skipped for lesson %s: %s", lesson_id, index_exc)

        logger.info("Ingested lesson %s (%s, %d pages)", lesson_id, filename, page_count)
        return {
            "lesson_id": lesson_id,
            "filename": filename,
            "status": "extracted",
            "page_count": page_count,
            "text_length": len(extracted_text),
        }

    except Exception as e:
        logger.exception("Ingest failed for lesson %s", lesson_id)
        await manager.send_error(client_id, "upload", f"Upload failed: {e}")
        # Mark lesson as failed in DB
        try:
            await asyncio.to_thread(
                lambda: supabase.table("lessons").update({
                    "status": "failed",
                    "error_message": str(e),
                    "error_stage": "ingest",
                }).eq("id", lesson_id).execute()
            )
        except Exception:
            logger.exception("Failed to update lesson status to failed")
        return {"error": str(e)}
