"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useLessonStore, ScriptData, ScriptScene } from "@/context/LessonContext";
import { Sparkles, ChevronDown, ChevronUp, Pencil, Check } from "lucide-react";
import { apiFetchJSON } from "@/lib/api";

export default function ScriptReview() {
  const store = useLessonStore();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deepReasoning, setDeepReasoning] = useState(true);
  const [expandedScene, setExpandedScene] = useState<number | null>(null);
  const [editingScene, setEditingScene] = useState<number | null>(null);
  const [editBuffer, setEditBuffer] = useState("");

  const generateScript = async () => {
    if (!store.lessonId) return;
    setLoading(true);
    store.addLog({ stage: "script", message: "Requesting script generation...", type: "info" });

    try {
      const data = await apiFetchJSON<{
        error?: string;
        script: ScriptData;
        processing_time?: number;
      }>("/api/generate-script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          client_id: store.clientId,
          deep_reasoning: deepReasoning,
        }),
      });
      if (data.error) throw new Error(data.error);

      store.setScriptData(data.script);
      store.setAudioPaths(null);
      store.setVideoPath(null);
      store.addLog({
        stage: "script",
        message: `Script ready: ${data.script.scenes.length} scenes (${data.processing_time?.toFixed(1)}s)`,
        type: "info",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Script generation failed";
      store.addLog({ stage: "script", message: msg, type: "error" });
    } finally {
      setLoading(false);
    }
  };

  const startEdit = (scene: ScriptScene) => {
    setEditingScene(scene.scene);
    setEditBuffer(scene.narration);
  };

  const saveEdit = async (sceneIndex: number) => {
    if (!store.scriptData) return;
    const updated = {
      scenes: store.scriptData.scenes.map((s, i) =>
        i === sceneIndex ? { ...s, narration: editBuffer } : s
      ),
    };

    setSaving(true);
    try {
      const data = await apiFetchJSON<{
        error?: string;
        script: ScriptData;
      }>("/api/update-script", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          client_id: store.clientId,
          script: updated,
        }),
      });
      if (data.error) throw new Error(data.error);

      store.setScriptData(data.script);
      store.setAudioPaths(null);
      store.setVideoPath(null);
      store.addLog({
        stage: "script",
        message: `Scene ${sceneIndex + 1} updated. Voice and video will regenerate from the saved script.`,
        type: "info",
      });
      setEditingScene(null);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Script save failed";
      store.addLog({ stage: "script", message: msg, type: "error" });
    } finally {
      setSaving(false);
    }
  };

  // Show generate button if we have a lesson but no script
  if (!store.scriptData) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" />
            AI Script Generation
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-4">
            Generate a structured lesson script from your uploaded PDF using Nova Pro AI.
          </p>
          <div className="mb-4 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
            Models used: `Amazon Nova Pro` for scene-based script generation and reasoning.
          </div>
          <div className="mb-4 flex items-center justify-between rounded-lg border p-3 text-sm">
            <div>
              <div className="font-medium">Deep Reasoning</div>
              <div className="text-muted-foreground">
                Uses Nova 2 Pro extended planning and logs the pedagogical trace.
              </div>
            </div>
            <Button
              type="button"
              variant={deepReasoning ? "default" : "outline"}
              onClick={() => setDeepReasoning((value) => !value)}
            >
              {deepReasoning ? "On" : "Off"}
            </Button>
          </div>
          <Button
            onClick={generateScript}
            disabled={!store.lessonId || loading}
            className="w-full"
          >
            {loading ? (
              <>
                <div className="h-4 w-4 border-2 border-current border-t-transparent rounded-full animate-spin mr-2" />
                Generating Script...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 mr-2" />
                Generate Script
              </>
            )}
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Show script scenes
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" />
            Lesson Script
          </CardTitle>
          <Badge variant="secondary">{store.scriptData.scenes.length} scenes</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          Models used: `Amazon Nova Pro` for script generation and pedagogical reasoning.
        </div>
        {!!store.scriptData.reasoning_trace?.length && (
          <div className="rounded-lg border bg-muted/30 p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">Reasoning Trace</span>
              <Badge variant="secondary">{store.scriptData.reasoning_mode ?? "standard"}</Badge>
            </div>
            <div className="space-y-2 text-sm text-muted-foreground">
              {store.scriptData.reasoning_trace.map((step, index) => (
                <div key={`${index}-${step}`}>
                  {index + 1}. {step}
                </div>
              ))}
            </div>
          </div>
        )}
        {store.scriptData.scenes.map((scene, index) => (
          <div
            key={scene.scene}
            className="border rounded-lg p-4 space-y-2"
          >
            <div
              className="flex items-center justify-between cursor-pointer"
              onClick={() =>
                setExpandedScene(expandedScene === index ? null : index)
              }
            >
              <div className="flex items-center gap-2">
                <Badge variant="outline">Scene {scene.scene}</Badge>
                <span className="font-medium text-sm">{scene.heading}</span>
              </div>
              {expandedScene === index ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </div>

            {expandedScene === index && (
              <div className="space-y-3 pt-2 border-t">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-muted-foreground uppercase">
                      Narration
                    </span>
                    {editingScene === scene.scene ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void saveEdit(index)}
                        disabled={saving}
                      >
                        <Check className="h-3 w-3 mr-1" />
                        {saving ? "Saving..." : "Save"}
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startEdit(scene)}
                      >
                        <Pencil className="h-3 w-3 mr-1" />
                        Edit
                      </Button>
                    )}
                  </div>
                  {editingScene === scene.scene ? (
                    <Textarea
                      value={editBuffer}
                      onChange={(e) => setEditBuffer(e.target.value)}
                      rows={4}
                    />
                  ) : (
                    <p className="text-sm">{scene.narration}</p>
                  )}
                </div>
                <div>
                  <span className="text-xs font-medium text-muted-foreground uppercase">
                    Visual Description
                  </span>
                  <p className="text-sm text-muted-foreground">
                    {scene.visual_description}
                  </p>
                </div>
                {scene.visual_prompt && (
                  <div>
                    <span className="text-xs font-medium text-muted-foreground uppercase">
                      Visual Prompt
                    </span>
                    <p className="text-sm text-muted-foreground">
                      {scene.visual_prompt}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        <Button
          variant="outline"
          onClick={generateScript}
          disabled={loading}
          className="w-full"
        >
          {loading ? "Regenerating..." : "Regenerate Script"}
        </Button>
      </CardContent>
    </Card>
  );
}
