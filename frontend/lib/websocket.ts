"use client";

import { useEffect, useRef } from "react";

export interface WSMessage {
  type: "progress" | "error" | "complete";
  stage?: string;
  message?: string;
  percentage?: number;
  [key: string]: unknown;
}

const WS_BASE = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000";

export function useWebSocket(
  clientId: string,
  onMessage: (msg: WSMessage) => void,
  onStatusChange?: (connected: boolean) => void
) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onMessageRef = useRef(onMessage);
  const onStatusRef = useRef(onStatusChange);

  useEffect(() => {
    onMessageRef.current = onMessage;
    onStatusRef.current = onStatusChange;
  }, [onMessage, onStatusChange]);

  useEffect(() => {
    if (!clientId) return;

    let isActive = true;

    const connect = () => {
      if (!isActive) return;

      try {
        const url = `${WS_BASE}/ws/${clientId}`;
        const ws = new WebSocket(url);
        wsRef.current = ws;

        ws.onopen = () => {
          onStatusRef.current?.(true);
        };

        ws.onmessage = (event) => {
          try {
            const data: WSMessage = JSON.parse(event.data);
            onMessageRef.current(data);
          } catch {
            // ignore unparseable messages
          }
        };

        ws.onclose = () => {
          wsRef.current = null;
          onStatusRef.current?.(false);
          if (isActive) {
            reconnectTimer.current = setTimeout(connect, 2000);
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        // ignore connection failures, will auto-retry
      }
    };

    connect();
    return () => {
      isActive = false;
      clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [clientId]);

  return wsRef;
}
