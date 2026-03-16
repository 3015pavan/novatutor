"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useLessonStore } from "@/context/LessonContext";
import { Film, Download, Loader2 } from "lucide-react";
import { apiFetchJSON } from "@/lib/api";

export default function VideoPlayer() {
  const store = useLessonStore();
  const [loading, setLoading] = useState(false);
  const hasAudio = !!store.audioPaths?.length;
  const hasVisuals = !!store.scriptData?.scenes?.every((scene) => !!scene.visual_video_url);

  const renderVideo = async () => {
    if (!store.lessonId) return;
    setLoading(true);
    store.addLog({ stage: "video", message: "Requesting video rendering...", type: "info" });

    try {
      const data = await apiFetchJSON<{
        error?: string;
        video_path: string;
        video_duration?: number;
      }>("/api/render-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          client_id: store.clientId,
        }),
      });
      if (data.error) throw new Error(data.error);

      store.setVideoPath(data.video_path);
      store.addLog({
        stage: "video",
        message: `Video ready! Duration: ${data.video_duration?.toFixed(1)}s`,
        type: "info",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Video rendering failed";
      store.addLog({ stage: "video", message: msg, type: "error" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Film className="h-5 w-5" />
            Lesson Video
          </CardTitle>
          {store.videoPath && (
            <a href={store.videoPath} download target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <Download className="h-4 w-4 mr-2" />
                Download
              </Button>
            </a>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Render the final lesson video using each scene's generated short reel as the animated background behind the synced narration.
        </p>
        <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          Models used: generated scene voice + scene reels, composed into the final lesson video with the FFmpeg render pipeline.
        </div>

        <Button
          onClick={renderVideo}
          disabled={!store.lessonId || !hasAudio || !hasVisuals || loading}
          className="w-full"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Rendering Video...
            </>
          ) : (
            <>
              <Film className="h-4 w-4 mr-2" />
              {store.videoPath ? "Render Again" : "Render Video"}
            </>
          )}
        </Button>

        {!hasAudio && (
          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Generate voice clips first so the rendered video can sync slides with narration.
          </div>
        )}

        {hasAudio && !hasVisuals && (
          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Generate scene reels in the Voice Synthesis section first. The final render now requires scene-specific reels so each background matches that scene's content.
          </div>
        )}

        {store.videoPath && (
          <div className="aspect-video rounded-lg overflow-hidden bg-black">
            <video
              src={store.videoPath}
              controls
              className="w-full h-full"
              preload="metadata"
            >
              Your browser does not support the video tag.
            </video>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
