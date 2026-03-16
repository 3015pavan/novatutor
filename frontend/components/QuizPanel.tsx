"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useLessonStore } from "@/context/LessonContext";
import { CheckCircle, XCircle, HelpCircle, Loader2 } from "lucide-react";
import { apiFetchJSON } from "@/lib/api";

interface QuizQuestion {
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
}

interface QuizResultData {
  score: number;
  total: number;
  details: {
    question: string;
    your_answer: number | null;
    correct_answer: number;
    is_correct: boolean;
    explanation: string;
  }[];
}

export default function QuizPanel() {
  const store = useLessonStore();
  const [loading, setLoading] = useState(false);
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizResultData | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const generateQuiz = async () => {
    if (!store.lessonId) return;
    setLoading(true);
    store.addLog({ stage: "quiz", message: "Generating quiz...", type: "info" });

    try {
      const data = await apiFetchJSON<{
        error?: string;
        questions: QuizQuestion[];
      }>("/api/generate-quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          client_id: store.clientId,
        }),
      });
      if (data.error) throw new Error(data.error);

      setQuestions(data.questions);
      store.setQuizData(data);
      store.addLog({
        stage: "quiz",
        message: `Quiz ready: ${data.questions.length} questions`,
        type: "info",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Quiz generation failed";
      store.addLog({ stage: "quiz", message: msg, type: "error" });
    } finally {
      setLoading(false);
    }
  };

  const submitQuiz = async () => {
    if (!store.lessonId || !questions) return;
    setSubmitting(true);

    try {
      const data = await apiFetchJSON<QuizResultData & { error?: string }>("/api/submit-quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: store.lessonId,
          answers,
        }),
      });
      if (data.error) throw new Error(data.error);
      setResult(data);
      store.addLog({
        stage: "quiz",
        message: `Score: ${data.score}/${data.total}`,
        type: "info",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Quiz submission failed";
      store.addLog({ stage: "quiz", message: msg, type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  // Generate button
  if (!questions) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HelpCircle className="h-5 w-5" />
            Lesson Quiz
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-4">
            Test your understanding with AI-generated quiz questions.
          </p>
          <div className="mb-4 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
            Models used: `Amazon Nova Pro` for quiz generation and answer explanation.
          </div>
          <Button
            onClick={generateQuiz}
            disabled={!store.lessonId || !store.scriptData || loading}
            className="w-full"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Generating Quiz...
              </>
            ) : (
              <>
                <HelpCircle className="h-4 w-4 mr-2" />
                Generate Quiz
              </>
            )}
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Show results
  if (result) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <HelpCircle className="h-5 w-5" />
              Quiz Results
            </CardTitle>
            <Badge
              variant={result.score >= result.total * 0.8 ? "default" : "destructive"}
              className="text-lg px-3 py-1"
            >
              {result.score}/{result.total}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {result.details.map((d, i) => (
            <div key={i} className="border rounded-lg p-4 space-y-2">
              <div className="flex items-start gap-2">
                {d.is_correct ? (
                  <CheckCircle className="h-5 w-5 text-green-500 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
                )}
                <p className="text-sm font-medium">{d.question}</p>
              </div>
              <p className="text-xs text-muted-foreground pl-7">{d.explanation}</p>
            </div>
          ))}
          <Button
            variant="outline"
            className="w-full"
            onClick={() => {
              setResult(null);
              setAnswers({});
            }}
          >
            Retake Quiz
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Quiz form
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HelpCircle className="h-5 w-5" />
          Lesson Quiz
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          Models used: `Amazon Nova Pro` for quiz generation and grading explanations.
        </div>
        {questions.map((q, qi) => (
          <div key={qi} className="space-y-3">
            <p className="text-sm font-medium">
              {qi + 1}. {q.question}
            </p>
            <div className="space-y-2 pl-4">
              {q.options.map((opt, oi) => (
                <label
                  key={oi}
                  className={`flex items-center gap-2 p-2 rounded-md cursor-pointer transition-colors text-sm
                    ${
                      answers[String(qi)] === oi
                        ? "bg-primary/10 border border-primary"
                        : "hover:bg-muted"
                    }`}
                >
                  <input
                    type="radio"
                    name={`q-${qi}`}
                    checked={answers[String(qi)] === oi}
                    onChange={() =>
                      setAnswers((prev) => ({ ...prev, [String(qi)]: oi }))
                    }
                    className="accent-primary"
                  />
                  {opt}
                </label>
              ))}
            </div>
          </div>
        ))}
        <Button
          onClick={submitQuiz}
          disabled={Object.keys(answers).length < questions.length || submitting}
          className="w-full"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : null}
          Submit Quiz ({Object.keys(answers).length}/{questions.length} answered)
        </Button>
      </CardContent>
    </Card>
  );
}
