"use client";

import { useCallback, useState } from "react";
import { useDropzone } from "react-dropzone";
import { Upload, FileText, CheckCircle, AlertCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useLessonStore } from "@/context/LessonContext";
import { apiFetchJSON } from "@/lib/api";

type UploadStatus = "idle" | "uploading" | "success" | "error";

export default function PDFUploader() {
  const store = useLessonStore();
  const [status, setStatus] = useState<UploadStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      const file = acceptedFiles[0];
      if (!file) return;

      if (!file.name.toLowerCase().endsWith(".pdf")) {
        setErrorMessage("Only PDF files are accepted");
        setStatus("error");
        return;
      }

      if (file.size > 10 * 1024 * 1024) {
        setErrorMessage("File too large (max 10MB)");
        setStatus("error");
        return;
      }

      setStatus("uploading");
      setErrorMessage(null);
      store.setFilename(file.name);
      store.addLog({
        stage: "upload",
        message: `Uploading ${file.name} (${(file.size / 1024 / 1024).toFixed(1)}MB)...`,
        type: "info",
      });

      try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("client_id", store.clientId);

        const data = await apiFetchJSON<{
          error?: string;
          lesson_id: string;
          page_count: number;
          text_length: number;
        }>("/api/ingest", {
          method: "POST",
          body: formData,
        });

        if (data.error) {
          throw new Error(data.error);
        }

        store.setLessonId(data.lesson_id);
        store.addLog({
          stage: "upload",
          message: `Ingested: ${data.page_count} pages, ${data.text_length.toLocaleString()} chars extracted`,
          type: "info",
        });
        setStatus("success");
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Upload failed";
        setErrorMessage(msg);
        setStatus("error");
        store.addLog({ stage: "upload", message: msg, type: "error" });
      }
    },
    [store]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "application/pdf": [".pdf"] },
    maxFiles: 1,
    disabled: status === "uploading",
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-5 w-5" />
          Upload PDF
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div
          {...getRootProps()}
          className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors
            ${isDragActive ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:border-primary/50"}
            ${status === "uploading" ? "opacity-50 pointer-events-none" : ""}
            ${status === "success" ? "border-green-500/50 bg-green-500/5" : ""}
            ${status === "error" ? "border-destructive/50 bg-destructive/5" : ""}
          `}
        >
          <input {...getInputProps()} />

          {status === "idle" && (
            <div className="space-y-2">
              <Upload className="h-10 w-10 mx-auto text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {isDragActive
                  ? "Drop the PDF here..."
                  : "Drag & drop a PDF, or click to select"}
              </p>
              <p className="text-xs text-muted-foreground/60">Max 10MB</p>
            </div>
          )}

          {status === "uploading" && (
            <div className="space-y-2">
              <div className="h-10 w-10 mx-auto border-4 border-primary border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-muted-foreground">
                Processing {store.filename}...
              </p>
            </div>
          )}

          {status === "success" && (
            <div className="space-y-2">
              <CheckCircle className="h-10 w-10 mx-auto text-green-500" />
              <p className="text-sm text-green-600 dark:text-green-400">
                {store.filename} uploaded successfully
              </p>
            </div>
          )}

          {status === "error" && (
            <div className="space-y-2">
              <AlertCircle className="h-10 w-10 mx-auto text-destructive" />
              <p className="text-sm text-destructive">{errorMessage}</p>
            </div>
          )}
        </div>

        {(status === "success" || status === "error") && (
          <div className="mt-4 flex justify-center">
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                setStatus("idle");
                setErrorMessage(null);
              }}
            >
              Upload Another
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
