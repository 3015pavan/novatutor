"use client";

import { useLessonStore } from "@/context/LessonContext";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useRef, useEffect } from "react";

export default function PipelineMonitor() {
  const { stage, percentage, logs, wsConnected } = useLessonStore();
  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Pipeline Monitor</CardTitle>
          <Badge variant={wsConnected ? "default" : "destructive"}>
            {wsConnected ? "Connected" : "Disconnected"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex justify-between items-center text-sm">
            <span className="font-medium capitalize">{stage}</span>
            <span className="text-muted-foreground">{percentage}%</span>
          </div>
          <Progress value={percentage} className="w-full" />
        </div>

        <div className="bg-zinc-950 text-green-400 p-4 rounded-md h-56 overflow-y-auto font-mono text-xs">
          {logs.length === 0 ? (
            <div className="text-zinc-500">Waiting for logs...</div>
          ) : (
            logs.map((log, index) => (
              <div
                key={index}
                className={`mb-1 ${log.type === "error" ? "text-red-400" : ""}`}
              >
                <span className="text-zinc-500">
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>{" "}
                <span className="text-blue-400">[{log.stage}]</span>{" "}
                {log.message}
              </div>
            ))
          )}
          <div ref={logsEndRef} />
        </div>
      </CardContent>
    </Card>
  );
}
