import asyncio
import json
import logging
from typing import Dict

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class ConnectionManager:
    def __init__(self) -> None:
        self._connections: Dict[str, WebSocket] = {}
        self._tasks: Dict[str, asyncio.Task] = {}

    async def connect(self, websocket: WebSocket, client_id: str) -> None:
        await websocket.accept()
        self._connections[client_id] = websocket
        logger.info("Client %s connected", client_id)

    def disconnect(self, client_id: str) -> None:
        self._connections.pop(client_id, None)
        logger.info("Client %s disconnected", client_id)

    async def send_progress(
        self, client_id: str, stage: str, message: str, percentage: int
    ) -> None:
        ws = self._connections.get(client_id)
        if ws is None:
            logger.warning("No connection for client %s, dropping message", client_id)
            return
        payload = json.dumps({
            "type": "progress",
            "stage": stage,
            "message": message,
            "percentage": min(max(percentage, 0), 100),
        })
        try:
            await ws.send_text(payload)
        except Exception:
            logger.exception("Failed to send to client %s, removing connection", client_id)
            self.disconnect(client_id)

    async def send_error(self, client_id: str, stage: str, message: str) -> None:
        ws = self._connections.get(client_id)
        if ws is None:
            return
        payload = json.dumps({
            "type": "error",
            "stage": stage,
            "message": message,
            "percentage": 0,
        })
        try:
            await ws.send_text(payload)
        except Exception:
            logger.exception("Failed to send error to client %s", client_id)
            self.disconnect(client_id)

    async def send_complete(self, client_id: str, data: dict | None = None) -> None:
        ws = self._connections.get(client_id)
        if ws is None:
            return
        payload = json.dumps({"type": "complete", "percentage": 100, **(data or {})})
        try:
            await ws.send_text(payload)
        except Exception:
            self.disconnect(client_id)

    def track_task(self, client_id: str, task: asyncio.Task) -> None:
        """Store task reference so it is not garbage collected."""
        self._tasks[client_id] = task
        task.add_done_callback(lambda t: self._on_task_done(client_id, t))

    def _on_task_done(self, client_id: str, task: asyncio.Task) -> None:
        self._tasks.pop(client_id, None)
        if task.exception():
            logger.error(
                "Background task for %s failed: %s", client_id, task.exception()
            )


manager = ConnectionManager()
