// Component: quiz taker.
"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { submitQuizAttempt, type QuizAttempt } from "@/lib/actions/quizzes";
import { cn, percent } from "@/lib/utils";

export type TakerQuestion = {
  id: string;
  prompt: string;
  options: { id: string; label: string }[];
};

/**
 * In-progress answers live in sessionStorage (this tab only, gone when it
 * closes) keyed by quiz + the attempt about to be made, so a reload or an
 * accidental back-swipe doesn't wipe a half-finished attempt. Nothing is sent
 * anywhere until Submit — which still goes through `submitQuizAttempt` (the
 * `submit_quiz_attempt` RPC) exactly as before — and a successful submit
 * clears the draft.
 *
 * Layout: long-form on ≥sm; below sm one question per screen with progress
 * dots and prev/next (pure CSS show/hide — every radio stays in the DOM).
 */
function draftKey(quizId: string, attemptNumber: number): string {
  return `lectern:quiz-draft:${quizId}:attempt-${attemptNumber}`;
}

export function QuizTaker({
  courseId,
  quizId,
  questions,
  attemptNumber,
}: {
  courseId: string;
  quizId: string;
  questions: TakerQuestion[];
  /** The attempt this sitting will become (previous attempts + 1). */
  attemptNumber: number;
}): React.ReactElement {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [restored, setRestored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QuizAttempt | null>(null);
  const [current, setCurrent] = useState(0);
  const promptRefs = useRef<(HTMLParagraphElement | null)[]>([]);
  const key = draftKey(quizId, attemptNumber);

  const answered = questions.filter((q) => answers[q.id]).length;
  const total = questions.length;
  const dirty = answered > 0 && !result;

  // Restore a draft once, after hydration (sessionStorage is client-only).
  // Only answers that still match a live question/option are kept.
  useEffect(() => {
    let draft: Record<string, string> = {};
    try {
      const raw = window.sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        for (const q of questions) {
          const v = parsed[q.id];
          if (typeof v === "string" && q.options.some((o) => o.id === v)) {
            draft[q.id] = v;
          }
        }
      }
    } catch {
      draft = {};
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot restore from browser-only storage
    if (Object.keys(draft).length > 0) setAnswers(draft);
    setRestored(true);
  }, [key, questions]);

  // Persist on every change (after the restore, so it can't clobber a draft).
  useEffect(() => {
    if (!restored || result) return;
    try {
      if (Object.keys(answers).length === 0) {
        window.sessionStorage.removeItem(key);
      } else {
        window.sessionStorage.setItem(key, JSON.stringify(answers));
      }
    } catch {
      // storage full / disabled — the quiz still works, just without a draft
    }
  }, [answers, key, restored, result]);

  // Warn before leaving with answers that haven't been submitted.
  useEffect(() => {
    if (!dirty || busy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, busy]);

  function goTo(i: number): void {
    const next = Math.max(0, Math.min(total - 1, i));
    setCurrent(next);
    // Move focus to the new prompt so screen readers and keyboard users land
    // on the question, and the page scrolls it into view.
    requestAnimationFrame(() => promptRefs.current[next]?.focus());
  }

  async function handleSubmit(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      const res = await submitQuizAttempt({ courseId, quizId, answers });
      if (res.error) setError(res.error);
      else if (res.attempt) {
        try {
          window.sessionStorage.removeItem(key);
        } catch {
          // ignore
        }
        setResult(res.attempt);
      }
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <Card className="border-primary/40">
        <CardContent
          className="flex flex-col items-center gap-2 py-12 text-center"
          role="status"
        >
          <p className="text-sm text-muted-foreground">Your score</p>
          <p className="font-display text-4xl font-bold text-primary-ink">
            {result.score}/{result.total}
          </p>
          <p className="text-sm text-muted-foreground">
            {percent(result.score, result.total)} · attempt #
            {result.attempt_number}
          </p>
        </CardContent>
      </Card>
    );
  }

  const submitButton = (className?: string): React.ReactElement => (
    <Button
      onClick={handleSubmit}
      disabled={busy || answered < total}
      aria-busy={busy || undefined}
      className={className}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      Submit quiz
    </Button>
  );

  const pct = total ? Math.round((answered / total) * 100) : 0;

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
    <div className="flex min-w-0 flex-col gap-4">
      {/* mobile progress: one dot per question; tap to jump */}
      <div className="flex flex-col gap-2 sm:hidden">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold">
            Question {current + 1} of {total}
          </span>
          <span className="text-muted-foreground" aria-live="polite">
            {answered}/{total} answered
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Questions">
          {questions.map((q, i) => (
            <button
              key={q.id}
              type="button"
              onClick={() => goTo(i)}
              aria-current={i === current ? "step" : undefined}
              aria-label={`Question ${i + 1}${answers[q.id] ? ", answered" : ""}`}
              className="focus-ring flex h-6 w-6 items-center justify-center rounded-full"
            >
              <span
                className={cn(
                  "block h-2.5 w-2.5 rounded-full",
                  answers[q.id] ? "bg-primary" : "bg-border",
                  i === current && "ring-2 ring-primary ring-offset-2"
                )}
              />
            </button>
          ))}
        </div>
      </div>

      {questions.map((q, i) => (
        <Card key={q.id} className={cn(i !== current && "max-sm:hidden")}>
          <CardContent className="flex flex-col gap-3 p-5 sm:p-6">
            <fieldset className="flex flex-col gap-3.5">
              <legend className="sr-only">
                Question {i + 1} of {total}
              </legend>
              <p
                ref={(el) => {
                  promptRefs.current[i] = el;
                }}
                tabIndex={-1}
                className="flex scroll-mt-20 items-start gap-3 font-display text-[17px] font-bold leading-snug outline-none"
              >
                <span className="mt-px flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted font-sans text-xs font-bold text-muted-foreground">
                  {i + 1}
                </span>
                <span className="min-w-0 pt-0.5">{q.prompt}</span>
              </p>
              <div className="flex flex-col gap-2 sm:pl-10">
                {q.options.map((o, oi) => (
                  <label
                    key={o.id}
                    className={cn(
                      "flex min-h-[46px] cursor-pointer items-center gap-3 rounded-[10px] border px-4 py-2.5 text-[15px] transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                      answers[q.id] === o.id
                        ? "border-primary bg-primary-soft font-medium shadow-[0_0_0_1px_var(--primary)]"
                        : "border-border-strong bg-card hover:border-primary/40 hover:bg-muted/60"
                    )}
                  >
                    <input
                      type="radio"
                      name={q.id}
                      checked={answers[q.id] === o.id}
                      onChange={() =>
                        setAnswers((prev) => ({ ...prev, [q.id]: o.id }))
                      }
                      className="h-4 w-4 shrink-0 accent-[var(--primary)]"
                    />
                    <span className="min-w-0 flex-1">{o.label}</span>
                    {oi < 26 && (
                      <span
                        aria-hidden
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-border-strong text-[10px] font-bold text-muted-foreground"
                      >
                        {String.fromCharCode(65 + oi)}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
          </CardContent>
        </Card>
      ))}

      {error && (
        <p className="text-sm text-destructive-ink" role="alert">
          {error}
        </p>
      )}

      {/* sm–lg: the long-form submit row (≥lg the progress rail carries it) */}
      <div className="flex flex-wrap items-center gap-3 max-sm:hidden lg:hidden">
        {submitButton()}
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {answered}/{total} answered
          {answered < total && " — answer every question to submit"}
        </span>
      </div>

      {/* mobile: prev / next, Submit on the last question */}
      <div className="flex flex-col gap-2 sm:hidden">
        <div className="grid grid-cols-2 gap-3">
          <Button
            type="button"
            variant="outline"
            size="touch"
            onClick={() => goTo(current - 1)}
            disabled={current === 0}
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>
          {current < total - 1 ? (
            <Button
              type="button"
              size="touch"
              onClick={() => goTo(current + 1)}
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          ) : (
            submitButton("h-11 text-base")
          )}
        </div>
        {current === total - 1 && answered < total && (
          <p className="text-center text-xs text-muted-foreground">
            {total - answered} unanswered — tap a dot above to jump back.
          </p>
        )}
      </div>
    </div>

    <aside className="sticky top-6 max-lg:hidden">
      <Card>
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-display text-[16.5px] font-bold">Progress</p>
            <p className="text-xs text-muted-foreground">Attempt {attemptNumber}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${pct}%` }}
              />
            </span>
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {answered} of {total} answered
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Jump to question">
            {questions.map((q, i) => (
              <button
                key={q.id}
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Question ${i + 1}${answers[q.id] ? ", answered" : ""}`}
                className={cn(
                  "focus-ring flex h-9 items-center justify-center rounded-lg border text-[13px] font-bold transition-colors",
                  answers[q.id]
                    ? "border-primary bg-primary text-white"
                    : "border-border-strong bg-card text-foreground-soft hover:bg-muted"
                )}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 border-t border-border pt-4">
            {submitButton("w-full")}
            <p className="text-center text-xs text-muted-foreground">
              {answered < total
                ? "Answer every question to enable submit. "
                : "Ready when you are. "}
              Answers are saved on this device until you submit.
            </p>
          </div>
        </CardContent>
      </Card>
    </aside>
    </div>
  );
}
