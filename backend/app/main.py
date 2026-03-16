import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings, setup_logging
from app.websocket import manager

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    setup_logging(settings.log_level)
    logger.info("NovaTutor API starting up")
    yield
    logger.info("NovaTutor API shutting down")


app = FastAPI(title="NovaTutor API", lifespan=lifespan)

# CORS - configurable via env
settings = get_settings()
origins = [o.strip() for o in settings.cors_origins.split(",")]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Routers - imported as iterations are built
from app.routers import ingest, script, voice, video, tutor  # noqa: E402

app.include_router(ingest.router, prefix="/api", tags=["ingest"])
app.include_router(script.router, prefix="/api", tags=["script"])
app.include_router(voice.router, prefix="/api", tags=["voice"])
app.include_router(video.router, prefix="/api", tags=["video"])
app.include_router(tutor.router, prefix="/api", tags=["tutor"])


@app.websocket("/ws/{client_id}")
async def websocket_endpoint(websocket: WebSocket, client_id: str):
    await manager.connect(websocket, client_id)
    try:
        while True:
            data = await websocket.receive_text()
            logger.debug("WS recv from %s: %s", client_id, data)
    except WebSocketDisconnect:
        manager.disconnect(client_id)


@app.get("/")
async def root():
    return {"status": "ok", "service": "NovaTutor API"}


@app.get("/api/test-flow")
async def test_flow(client_id: str):
    """Test endpoint that sends 5 progress updates to verify WebSocket works."""

    async def _run_test():
        stages = [
            ("uploading", "Uploading PDF...", 20),
            ("extracting", "Extracting text...", 40),
            ("scripting", "Generating script...", 60),
            ("voicing", "Synthesizing voice...", 80),
            ("rendering", "Rendering video...", 100),
        ]
        for stage, message, pct in stages:
            await asyncio.sleep(1)
            await manager.send_progress(client_id, stage, message, pct)

    task = asyncio.create_task(_run_test())
    manager.track_task(client_id, task)
    return {"status": "started", "client_id": client_id}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
