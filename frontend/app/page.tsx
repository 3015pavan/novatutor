"use client";

import { useCallback } from "react";
import { useLessonStore, PipelineStage, ScriptData } from "@/context/LessonContext";
import { useWebSocket, WSMessage } from "@/lib/websocket";
import { apiFetchJSON } from "@/lib/api";
import PipelineMonitor from "@/components/PipelineMonitor";
import PDFUploader from "@/components/PDFUploader";
import ScriptReview from "@/components/ScriptReview";
import AudioPreview from "@/components/AudioPreview";
import VideoPlayer from "@/components/VideoPlayer";
import QuizPanel from "@/components/QuizPanel";
import LiveSessionCard from "@/components/LiveSessionCard";
import RealWorldContextCard from "@/components/RealWorldContextCard";
import VisualAnalysisCard from "@/components/VisualAnalysisCard";
import TutorChat from "@/components/TutorChat";

export default function Home() {
  const store = useLessonStore();

  const refreshLessonState = useCallback(async () => {
    if (!store.lessonId) return;

    try {
      const data = await apiFetchJSON<{
        status: PipelineStage;
        script_data?: ScriptData | null;
        audio_paths?: string[] | null;
        video_path?: string | null;
      }>(`/api/lessons/${store.lessonId}`);

      if (data.script_data) {
        store.setScriptData(data.script_data);
      }
      store.setAudioPaths(data.audio_paths ?? null);
      store.setVideoPath(data.video_path ?? null);
      store.setStage(data.status);
    } catch {
      // ignore sync failures; websocket/log flow still provides feedback
    }
  }, [store]);

  const handleWSMessage = useCallback(
    (msg: WSMessage) => {
      if (msg.type === "progress") {
        if (msg.stage) store.setStage(msg.stage as PipelineStage);
        store.setPercentage(msg.percentage ?? 0);
        store.addLog({
          stage: (msg.stage as string) ?? "",
          message: (msg.message as string) ?? "",
          type: "info",
        });
        if (msg.stage === "scripted" || msg.stage === "voiced" || msg.stage === "rendered") {
          void refreshLessonState();
        }
      } else if (msg.type === "error") {
        store.setStage("failed");
        store.setError((msg.message as string) ?? "Unknown error");
        store.addLog({
          stage: (msg.stage as string) ?? "",
          message: (msg.message as string) ?? "",
          type: "error",
        });
      } else if (msg.type === "complete") {
        store.setStage("completed");
        store.setPercentage(100);
        store.addLog({
          stage: "complete",
          message: "Pipeline finished",
          type: "info",
        });
      }
    },
    [refreshLessonState, store]
  );

  const handleStatusChange = useCallback(
    (connected: boolean) => {
      store.setWsConnected(connected);
      if (connected) {
        store.addLog({
          stage: "system",
          message: "WebSocket connected",
          type: "info",
        });
      }
    },
    [store]
  );

  useWebSocket(store.clientId, handleWSMessage, handleStatusChange);

  return (
    <main className="min-h-screen bg-background">
      <div className="container mx-auto py-8 px-4 space-y-8 max-w-4xl">
        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold tracking-tight">NovaTutor</h1>
          <p className="text-muted-foreground">
            An AI-powered learning-content pipeline that transforms a simple PDF into an interactive lesson experience.
          </p>
        </div>

        {/* PDF Uploader */}
        <PDFUploader />

        {/* Script Generation - show after upload */}
        {store.lessonId && <ScriptReview />}

        {/* Voice Synthesis - show after script */}
        {store.scriptData && <AudioPreview />}

        {/* Video Rendering - show after script */}
        {store.scriptData && <VideoPlayer />}

        {/* Quiz - show after script exists */}
        {store.scriptData && <QuizPanel />}

        {store.lessonId && <LiveSessionCard />}
        {store.lessonId && <VisualAnalysisCard />}
        {store.lessonId && <RealWorldContextCard />}

        {/* Pipeline Monitor - always visible */}
        <PipelineMonitor />
      </div>

      {/* Floating chat tutor */}
      <TutorChat />
    </main>
  );
}
