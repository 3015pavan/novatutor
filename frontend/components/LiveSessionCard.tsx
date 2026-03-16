"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useLessonStore } from "@/context/LessonContext";
import { apiFetchJSON } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Volume2, VolumeX } from "lucide-react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal?: boolean;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultLike[];
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    SpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

const WS_BASE = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000";

interface LiveMessage {
  role: "user" | "assistant";
  text: string;
}

export default function LiveSessionCard() {
  const store = useLessonStore();
  const [active, setActive] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [streamingText, setStreamingText] = useState("");
  const [manualInput, setManualInput] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;

    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      const results = Array.from(event.results).slice(event.resultIndex);
      const transcript = results.map((result) => result[0]?.transcript ?? "").join(" ").trim();
      if (!transcript) return;

      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      store.addLog({
        stage: "live",
        message: `User interruption detected: ${transcript}`,
        type: "info",
      });

      const hasFinal = results.some((result) => result.isFinal);
      if (hasFinal && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "utterance", text: transcript }));
        setMessages((current) => [...current, { role: "user", text: transcript }]);
      }
    };
    recognitionRef.current = recognition;
  }, [store]);

  const speak = (text: string) => {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  };

  const sendManualUtterance = () => {
    const text = manualInput.trim();
    if (!text || wsRef.current?.readyState !== WebSocket.OPEN) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
    wsRef.current.send(JSON.stringify({ type: "utterance", text }));
    setMessages((current) => [...current, { role: "user", text }]);
    setManualInput("");
  };

  const openLiveSocket = () => {
    if (!store.lessonId) return;
    const ws = new WebSocket(`${WS_BASE}/api/live-tutor/${store.lessonId}/${store.clientId}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      const payload = JSON.parse(event.data) as { type: string; text?: string; message?: string; voice_activity_detection?: string };
      if (payload.type === "ready") {
        store.addLog({
          stage: "live",
          message: `Live tutor connected with VAD ${payload.voice_activity_detection ?? "high"}`,
          type: "info",
        });
        return;
      }
      if (payload.type === "assistant_chunk") {
        setStreamingText((current) => current + (payload.text ?? ""));
        return;
      }
      if (payload.type === "assistant_done") {
        const text = payload.text ?? "";
        setStreamingText("");
        setMessages((current) => [...current, { role: "assistant", text }]);
        speak(text);
        return;
      }
      if (payload.type === "error") {
        store.addLog({
          stage: "live",
          message: payload.message ?? "Live tutor error",
          type: "error",
        });
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
    };
  };

  const toggleSession = async () => {
    if (!store.lessonId) return;
    if (!active) {
      const data = await apiFetchJSON<{
        session_mode: string;
        voice_activity_detection: string;
        interruptible: boolean;
        notes: string[];
      }>("/api/live-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lesson_id: store.lessonId }),
      });
      setNotes(data.notes);
      openLiveSocket();
      recognitionRef.current?.start();
      setActive(true);
      store.addLog({
        stage: "live",
        message: `Live tutor ready (${data.session_mode}, VAD ${data.voice_activity_detection})`,
        type: "info",
      });
      return;
    }

    recognitionRef.current?.stop();
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
    wsRef.current?.close();
    wsRef.current = null;
    setStreamingText("");
    setActive(false);
    store.addLog({ stage: "live", message: "Live tutor session stopped", type: "info" });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Live Session</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Start an interruptible tutor mode. Your voice is transcribed live, the tutor answers over a dedicated websocket, and speech playback stops the moment you interrupt.
        </p>
        <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          Models used: `Amazon Nova Sonic` for live tutor responses, browser speech recognition for user input, and browser speech synthesis for spoken playback.
        </div>
        <Button onClick={toggleSession} className="w-full">
          {active ? "Stop Live Session" : "Start Live Session"}
        </Button>
        <div className="flex items-center gap-2 rounded-lg border p-3 text-sm">
          {isSpeaking ? (
            <Volume2 className="h-4 w-4 text-emerald-500" />
          ) : (
            <VolumeX className="h-4 w-4 text-muted-foreground" />
          )}
          <span className={isSpeaking ? "text-emerald-500" : "text-muted-foreground"}>
            {isSpeaking ? "Tutor speaking" : active ? "Listening for you to speak" : "Live tutor idle"}
          </span>
        </div>
        {!!notes.length && (
          <div className="space-y-2 text-sm text-muted-foreground">
            {notes.map((note) => (
              <div key={note}>{note}</div>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <Input
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="Type a question if speech recognition does not trigger..."
            disabled={!active}
          />
          <Button onClick={sendManualUtterance} disabled={!active || !manualInput.trim()}>
            Send
          </Button>
        </div>
        {(messages.length > 0 || streamingText) && (
          <div className="space-y-2 rounded-lg border p-3 text-sm">
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`}>
                <span className="font-medium capitalize">{message.role}:</span> {message.text}
              </div>
            ))}
            {streamingText && (
              <div>
                <span className="font-medium">assistant:</span> {streamingText}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
