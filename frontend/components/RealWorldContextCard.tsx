"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useLessonStore } from "@/context/LessonContext";
import { apiFetchJSON } from "@/lib/api";

interface Citation {
  title: string;
  url: string;
  published: string;
}

export default function RealWorldContextCard() {
  const store = useLessonStore();
  const [bullets, setBullets] = useState<string[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [mode, setMode] = useState("");
  const [loading, setLoading] = useState(false);

  const fetchContext = async () => {
    if (!store.lessonId) return;
    setLoading(true);
    try {
      const data = await apiFetchJSON<{
        bullets: string[];
        citations: Citation[];
        mode: string;
      }>("/api/real-world-context", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          client_id: store.clientId,
        }),
      });
      setBullets(data.bullets);
      setCitations(data.citations);
      setMode(data.mode);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Real-World Context</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Pull in current research or live examples related to the uploaded lesson topic.
        </p>
        <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          Models used: live web-backed retrieval for current examples, summarized into lesson-friendly context.
        </div>
        <Button onClick={fetchContext} disabled={loading} className="w-full">
          {loading ? "Finding live examples..." : "Find Real Example"}
        </Button>
        {bullets.length > 0 && (
          <div className="space-y-3">
            {mode && <div className="text-xs uppercase tracking-wide text-muted-foreground">{mode}</div>}
            {bullets.map((bullet) => (
              <div key={bullet} className="rounded-lg border p-3 text-sm">
                {bullet}
              </div>
            ))}
            {citations.map((citation) => (
              <a
                key={citation.url}
                href={citation.url}
                target="_blank"
                rel="noreferrer"
                className="block text-sm text-blue-600 underline"
              >
                {citation.title} ({citation.published})
              </a>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
