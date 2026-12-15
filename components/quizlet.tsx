"use client";

// Ungraded in-lesson knowledge check (authoring-v2 P2.3, locked decision 4).
//
// NEVER PERSISTS ANSWERS. This island records nothing: no fetch, no supabase,
// no localStorage/sessionStorage, no cookies. Selection state is local React
// state and evaporates on unmount. The ONLY persistence anywhere near a quizlet
// is the *lesson completion tick* — and that is the existing
// `toggleLessonComplete` server action, surfaced as an ordinary <form> only
// when the lesson page supplies `lessonContext`. Answers themselves are never
// sent to it. Do not add any storage/network write to this file — the e2e
// check `quizlet-directive-renders-and-never-persists-answers` statically
// asserts this module imports no fetch/supabase.

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toggleLessonComplete } from "@/lib/actions/lessons";
import { parseQuizlet, type QuizletQuestion } from "@/lib/quizlet-dsl";
import { cn } from "@/lib/utils";

/** Supplied by the lesson page so an all-correct quizlet can offer the real
 *  completion flow. Absent in previews/authoring → visual-only "nice work". */
export interface QuizletLessonContext {
  courseId: string;
  lessonId: string;
}

/** One question. Reports its correctness up so the parent can gate the
 *  completion affordance — reporting only, nothing is persisted. */
function QuestionCard({
  q,
  onResolve,
}: {
  q: QuizletQuestion;
  onResolve: (ok: boolean) => void;
}): React.ReactElement {
  const [picked, setPicked] = useState<number | null>(null);
  const answered = picked !== null;
  const isCorrect = answered && picked === q.correctIndex;

  const pick = (i: number) => {
    setPicked(i);
    onResolve(i === q.correctIndex);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium text-foreground">{q.prompt}</p>
      <div className="flex flex-col gap-1.5" role="group">
        {q.options.map((opt, i) => {
          const chosen = picked === i;
          const reveal = answered && (i === q.correctIndex || chosen);
          return (
            <button
              key={i}
              type="button"
              onClick={() => pick(i)}
              aria-pressed={chosen}
              className={cn(
                "flex items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                !answered && "border-border bg-card hover:bg-muted",
                reveal && i === q.correctIndex && "border-success/50 bg-success/10",
                reveal && chosen && i !== q.correctIndex && "border-destructive/50 bg-destructive/10",
                answered && !reveal && "border-border bg-card opacity-70"
              )}
            >
              <span>{opt}</span>
              {reveal && i === q.correctIndex && (
                <span className="text-success" aria-hidden>
                  ✓
                </span>
              )}
              {reveal && chosen && i !== q.correctIndex && (
                <span className="text-destructive" aria-hidden>
                  ✗
                </span>
              )}
            </button>
          );
        })}
      </div>
      {answered && (
        <div className="text-sm">
          <span
            className={cn(
              "font-semibold",
              isCorrect ? "text-success" : "text-destructive"
            )}
          >
            {isCorrect ? "Correct!" : "Not quite."}
          </span>{" "}
          {q.explanation && <span className="text-muted-foreground">{q.explanation}</span>}
          {!isCorrect && (
            <button
              type="button"
              onClick={() => {
                setPicked(null);
                onResolve(false);
              }}
              className="ml-2 text-primary underline"
            >
              try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function Quizlet({
  payload,
  lessonContext,
}: {
  payload: string;
  lessonContext?: QuizletLessonContext;
}): React.ReactElement | null {
  const questions = parseQuizlet(payload);
  // Correctness per question, in local state only — never stored. Drives the
  // all-correct completion affordance.
  const [correctness, setCorrectness] = useState<boolean[]>(() =>
    questions.map(() => false)
  );

  if (questions.length === 0) return null;

  const allCorrect =
    correctness.length === questions.length && correctness.every(Boolean);

  return (
    <div className="my-2 flex flex-col gap-4 rounded-xl border border-primary/20 bg-secondary/40 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-primary">
        Knowledge check · ungraded · your answers are not recorded
      </p>
      {questions.map((q, i) => (
        <QuestionCard
          key={i}
          q={q}
          onResolve={(ok) =>
            setCorrectness((prev) => {
              if (prev[i] === ok) return prev;
              const next = [...prev];
              next[i] = ok;
              return next;
            })
          }
        />
      ))}
      {allCorrect && (
        <div className="flex flex-col gap-2 rounded-lg border border-success/40 bg-success/10 p-3">
          <p className="text-sm font-semibold text-success">
            Nice work — you answered every question correctly.
          </p>
          {lessonContext ? (
            <form action={toggleLessonComplete}>
              <input type="hidden" name="courseId" value={lessonContext.courseId} />
              <input type="hidden" name="lessonId" value={lessonContext.lessonId} />
              <input type="hidden" name="completed" value="true" />
              <Button type="submit" size="sm" variant="secondary">
                <CheckCircle2 className="h-4 w-4" />
                Mark this lesson complete
              </Button>
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">
              Mark the lesson complete when you&apos;re ready.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
