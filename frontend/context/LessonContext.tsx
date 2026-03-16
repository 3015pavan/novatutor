"use client";

import { create } from "zustand";

export type PipelineStage =
  | "idle"
  | "uploading"
  | "uploaded"
  | "extracting"
  | "extracted"
  | "scripting"
  | "scripted"
  | "voicing"
  | "voiced"
  | "rendering"
  | "rendered"
  | "quizzing"
  | "completed"
  | "failed";

export interface LogEntry {
  timestamp: string;
  stage: string;
  message: string;
  type: "info" | "error";
}

export interface ScriptScene {
  scene: number;
  heading: string;
  narration: string;
  visual_description: string;
  concept_name?: string | null;
  visual_prompt?: string | null;
  visual_video_url?: string | null;
  page_anchor?: number | null;
}

export interface ScriptData {
  scenes: ScriptScene[];
  reasoning_mode?: string;
  reasoning_trace?: string[];
}

interface LessonState {
  clientId: string;
  lessonId: string | null;
  filename: string | null;
  stage: PipelineStage;
  percentage: number;
  logs: LogEntry[];
  scriptData: ScriptData | null;
  audioPaths: string[] | null;
  videoPath: string | null;
  quizData: unknown | null;
  error: string | null;
  wsConnected: boolean;

  // Actions
  setLessonId: (id: string) => void;
  setFilename: (name: string) => void;
  setStage: (stage: PipelineStage) => void;
  setPercentage: (pct: number) => void;
  addLog: (entry: Omit<LogEntry, "timestamp">) => void;
  setScriptData: (data: ScriptData) => void;
  setAudioPaths: (paths: string[] | null) => void;
  setVideoPath: (path: string | null) => void;
  setQuizData: (data: unknown) => void;
  setError: (error: string | null) => void;
  setWsConnected: (connected: boolean) => void;
  reset: () => void;
}

const generateClientId = () =>
  `client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const initialState = {
  clientId: generateClientId(),
  lessonId: null as string | null,
  filename: null as string | null,
  stage: "idle" as PipelineStage,
  percentage: 0,
  logs: [] as LogEntry[],
  scriptData: null as ScriptData | null,
  audioPaths: null as string[] | null,
  videoPath: null as string | null,
  quizData: null as unknown | null,
  error: null as string | null,
  wsConnected: false,
};

export const useLessonStore = create<LessonState>((set) => ({
  ...initialState,
  setLessonId: (id) => set({ lessonId: id }),
  setFilename: (name) => set({ filename: name }),
  setStage: (stage) => set({ stage }),
  setPercentage: (pct) => set({ percentage: pct }),
  addLog: (entry) =>
    set((state) => ({
      logs: [...state.logs, { ...entry, timestamp: new Date().toISOString() }],
    })),
  setScriptData: (data) => set({ scriptData: data }),
  setAudioPaths: (paths) => set({ audioPaths: paths }),
  setVideoPath: (path) => set({ videoPath: path }),
  setQuizData: (data) => set({ quizData: data }),
  setError: (error) => set({ error }),
  setWsConnected: (connected) => set({ wsConnected: connected }),
  reset: () => set({ ...initialState, clientId: generateClientId() }),
}));
