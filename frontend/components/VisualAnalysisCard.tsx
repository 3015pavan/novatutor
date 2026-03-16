"use client";

import { useState } from "react";
import Image from "next/image";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLessonStore } from "@/context/LessonContext";
import { apiFetchJSON } from "@/lib/api";

export default function VisualAnalysisCard() {
  const store = useLessonStore();
  const [question, setQuestion] = useState("Explain the chart on page 4");
  const [reply, setReply] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [retrievedPages, setRetrievedPages] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);

  const analyze = async () => {
    if (!store.lessonId || !question.trim()) return;
    setLoading(true);
    try {
      const data = await apiFetchJSON<{
        reply: string;
        page_anchor?: number | null;
        image_url?: string | null;
        retrieved_pages?: number[];
      }>("/api/analyze-visual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          question,
          client_id: store.clientId,
        }),
      });
      setReply(data.reply);
      setImageUrl(data.image_url ?? null);
      setRetrievedPages(data.retrieved_pages ?? []);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>See-and-Speak</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Ask about a diagram or chart in the PDF and the tutor will pull the referenced page into context.
        </p>
        <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          Models used: `Amazon Nova Pro` for explanation and multimodal lesson context retrieval.
        </div>
        <div className="flex gap-2">
          <Input value={question} onChange={(e) => setQuestion(e.target.value)} />
          <Button onClick={analyze} disabled={loading}>
            {loading ? "Analyzing..." : "Analyze"}
          </Button>
        </div>
        {imageUrl && (
          <div className="relative h-72 overflow-hidden rounded-lg border">
            <Image
              src={imageUrl}
              alt="Referenced lesson page"
              fill
              unoptimized
              className="object-contain"
            />
          </div>
        )}
        {reply && <div className="rounded-lg border p-4 text-sm">{reply}</div>}
        {retrievedPages.length > 0 && (
          <div className="text-xs text-muted-foreground">
            Retrieved pages: {retrievedPages.join(", ")}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
