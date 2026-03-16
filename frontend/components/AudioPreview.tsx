"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScriptScene, useLessonStore } from "@/context/LessonContext";
import { Volume2, Loader2, Film } from "lucide-react";
import { apiFetchJSON } from "@/lib/api";

interface LessonStatePayload {
  status: string;
  audio_paths?: string[] | null;
  video_path?: string | null;
}

export default function AudioPreview() {
  const store = useLessonStore();
  const [loading, setLoading] = useState(false);
  const [visualLoading, setVisualLoading] = useState(false);
  const [autoPlayIndex, setAutoPlayIndex] = useState<number | null>(null);
  const audioRefs = useRef<(HTMLAudioElement | null)[]>([]);
  const hasAudio = !!store.audioPaths?.length;
  const hasVisuals = !!store.scriptData?.scenes?.some((scene) => scene.visual_video_url);

  const syncLessonState = async () => {
    if (!store.lessonId) return;

    const data = await apiFetchJSON<LessonStatePayload>(`/api/lessons/${store.lessonId}`);
    store.setAudioPaths(data.audio_paths ?? null);
    store.setVideoPath(data.video_path ?? null);
  };

  const generateVoice = async () => {
    if (!store.lessonId) return;
    setLoading(true);
    store.addLog({ stage: "voice", message: "Requesting voice synthesis...", type: "info" });

    try {
      const data = await apiFetchJSON<{
        error?: string;
        audio_paths: string[];
      }>("/api/generate-voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          client_id: store.clientId,
        }),
      });
      if (data.error) throw new Error(data.error);

      store.setAudioPaths(data.audio_paths);
      store.setVideoPath(null);
      setAutoPlayIndex(0);
      store.addLog({
        stage: "voice",
        message: `${data.audio_paths.length} audio clips generated`,
        type: "info",
      });
    } catch (error) {
      try {
        await syncLessonState();
      } catch {
        // ignore follow-up sync failures
      }
      const msg = error instanceof Error ? error.message : "Voice generation failed";
      store.addLog({ stage: "voice", message: msg, type: "error" });
    } finally {
      setLoading(false);
    }
  };

  const generateVisuals = async () => {
    if (!store.lessonId) return;
    setVisualLoading(true);
    store.addLog({ stage: "video", message: "Requesting scene-specific Nova Reel loops...", type: "info" });

    try {
      const data = await apiFetchJSON<{
        error?: string;
        scenes?: ScriptScene[];
      }>("/api/generate-visuals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          client_id: store.clientId,
        }),
      });
      if (data.error) throw new Error(data.error);
      if (data.scenes && store.scriptData) {
        store.setScriptData({ ...store.scriptData, scenes: data.scenes });
      }
      store.setVideoPath(null);
      store.addLog({
        stage: "video",
        message: "Scene reels generated from scene content and ready for render backgrounds",
        type: "info",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Visual generation failed";
      store.addLog({ stage: "video", message: msg, type: "error" });
    } finally {
      setVisualLoading(false);
    }
  };

  useEffect(() => {
    const audioElements = audioRefs.current;
    return () => {
      audioElements.forEach((audio) => audio?.pause());
    };
  }, []);

  useEffect(() => {
    if (autoPlayIndex === null) return;
    const nextAudio = audioRefs.current[autoPlayIndex];
    if (!nextAudio) return;
    void nextAudio.play().catch(() => {
      // Browser autoplay may be blocked; leave manual controls available.
    });
  }, [autoPlayIndex, store.audioPaths]);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Volume2 className="h-5 w-5" />
            Voice Synthesis
          </CardTitle>
          <Badge variant="secondary">
            {hasAudio ? `${store.audioPaths?.length ?? 0} clips` : "Not generated"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Generate narration and a short content-related Reel for each scene here, then render the final video with those scene reels as the backgrounds.
        </p>
        <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          Models used: `Amazon Polly` for primary voice synthesis with `gTTS` fallback, and `Amazon Nova Reel` for scene reel generation with a local visual fallback.
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <Button
            onClick={generateVoice}
            disabled={!store.lessonId || !store.scriptData || loading}
            className="w-full"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Synthesizing Voice...
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4 mr-2" />
                {hasAudio ? "Regenerate Voice" : "Generate Voice"}
              </>
            )}
          </Button>

          <Button
            onClick={generateVisuals}
            disabled={!store.lessonId || !store.scriptData || visualLoading}
            variant="outline"
            className="w-full"
          >
            {visualLoading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Generating Scene Reels...
              </>
            ) : (
              <>
                <Film className="h-4 w-4 mr-2" />
                {hasVisuals ? "Regenerate Scene Reels" : "Generate Scene Reels"}
              </>
            )}
          </Button>
        </div>

        {!hasAudio && !hasVisuals && (
          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Voice clips and scene-specific short reels will appear here once generation finishes.
          </div>
        )}

        {store.scriptData?.scenes.map((scene, index) => {
          const url = store.audioPaths?.[index];
          return (
            <div key={`${scene.scene}-${scene.heading}`} className="grid gap-3 rounded-lg border p-3 md:grid-cols-[1.15fr_0.85fr]">
              <div className="space-y-2">
                <div>
                  <p className="text-sm font-medium">
                    Scene {index + 1}: {scene.heading ?? "Untitled Scene"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {scene.narration?.slice(0, 180) ?? ""}
                  </p>
                </div>
                {url ? (
                  <audio
                    ref={(element) => {
                      audioRefs.current[index] = element;
                    }}
                    controls
                    preload="metadata"
                    className="w-full"
                    src={url}
                    onPlay={() => {
                      setAutoPlayIndex(index);
                      audioRefs.current.forEach((audio, audioIndex) => {
                        if (audioIndex !== index) {
                          audio?.pause();
                        }
                      });
                    }}
                    onEnded={() => {
                      if (!store.audioPaths) return;
                      const nextIndex = index + 1;
                      if (nextIndex < store.audioPaths.length) {
                        setAutoPlayIndex(nextIndex);
                      }
                    }}
                  >
                    Your browser does not support audio playback.
                  </audio>
                ) : (
                  <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                    Voice clip not generated yet for this scene.
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {scene.visual_video_url ? (
                  <div className="overflow-hidden rounded-lg border bg-black">
                    <video
                      src={scene.visual_video_url}
                      className="aspect-video h-full w-full object-cover"
                      autoPlay
                      muted
                      loop
                      playsInline
                    />
                  </div>
                ) : (
                  <div className="flex aspect-video items-center justify-center rounded-lg border border-dashed bg-muted/20 text-xs text-muted-foreground">
                    Scene reel not generated yet.
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {scene.concept_name ?? scene.heading}
                </p>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
