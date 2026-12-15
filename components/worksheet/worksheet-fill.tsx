// Component: worksheet fill.
"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CheckCircle2, Eye, Loader2, Lock, Pencil, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PrintButton } from "@/components/print-button";
import { ActivityBody } from "@/components/worksheet/activities";
import { WorksheetPrint } from "@/components/worksheet/worksheet-print";
import { restartWorksheet, saveWorksheetResponse, submitWorksheet } from "@/lib/actions/worksheets";
import { DISPLAY_TZ, formatShortDateTime, formatTime } from "@/lib/utils";
import {
  activityProgress,
  worksheetProgress,
  type Answers,
  type CheckResult,
  type WorksheetForm,
} from "@/lib/curriculum/worksheet-form";

const AUTOSAVE_DEBOUNCE_MS = 1200;
type Status = "idle" | "saving" | "saved" | "error";


/**
 * The student's fillable worksheet: pre-filled name and date, "N of M answered", debounced autosave
 * plus a save on blur (same behaviour as the My notes panel), Submit, Try again, and a printable
 * view. Answers are keyed by stable item ids; the on-screen order is reshuffled per attempt.
 */
export function WorksheetFill({
  title,
  form,
  courseId,
  assignmentId,
  studentId,
  studentName,
  initialAnswers,
  initialAttempt,
  initialSavedAt,
  initialResult,
  submittedAt,
  graded,
}: {
  title: string;
  form: WorksheetForm;
  courseId: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  initialAnswers: Answers;
  initialAttempt: number;
  initialSavedAt: string | null;
  initialResult: CheckResult | null;
  submittedAt: string | null;
  graded: boolean;
}): React.ReactElement {
  const [answers, setAnswers] = useState<Answers>(initialAnswers);
  const [attempt, setAttempt] = useState(initialAttempt);
  const [view, setView] = useState<"fill" | "print">("fill");
  const [status, setStatus] = useState<Status>(initialSavedAt ? "saved" : "idle");
  const [savedAt, setSavedAt] = useState<Date | null>(initialSavedAt ? new Date(initialSavedAt) : null);
  const [result, setResult] = useState<CheckResult | null>(initialResult);
  const [stale, setStale] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(submittedAt);
  const [error, setError] = useState<string | null>(null);
  // School-zone date so the server and client renders agree (suppressHydrationWarning still covers a render that spans midnight).
  const today = new Date().toLocaleDateString("en-US", { timeZone: DISPLAY_TZ, weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const [pending, startTransition] = useTransition();

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<Answers>(initialAnswers);
  const savedJson = useRef<string>(JSON.stringify(initialAnswers));
  const inFlight = useRef(false);
  const queued = useRef(false);
  const generation = useRef(0);

  async function flush(): Promise<boolean> {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (graded) return true;
    if (inFlight.current) {
      queued.current = true;
      return true;
    }
    const json = JSON.stringify(latest.current);
    if (json === savedJson.current) return true;
    inFlight.current = true;
    const gen = generation.current;
    setStatus("saving");
    let failed = false;
    try {
      const res = await saveWorksheetResponse({ courseId, assignmentId, answers: latest.current });
      failed = Boolean(res.error);
    } catch {
      failed = true;
    }
    inFlight.current = false;
    if (gen !== generation.current) return true; // a restart happened mid-save
    if (failed) {
      queued.current = false;
      setStatus("error");
      return false;
    }
    savedJson.current = json;
    if (queued.current || JSON.stringify(latest.current) !== json) {
      queued.current = false;
      return flush();
    }
    setSavedAt(new Date());
    setStatus("saved");
    return true;
  }

  function change(n: number, value: ((prev: unknown) => unknown) | string | unknown[]): void {
    const prev = latest.current[String(n)];
    const next = { ...latest.current, [String(n)]: typeof value === "function" ? (value as (p: unknown) => unknown)(prev) : value };
    latest.current = next;
    setAnswers(next);
    setStale(true);
    setStatus("idle");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_DEBOUNCE_MS);
  }

  useEffect(
    () => () => {
      if (timer.current && JSON.stringify(latest.current) !== savedJson.current && !graded) {
        void saveWorksheetResponse({ courseId, assignmentId, answers: latest.current });
      }
      if (timer.current) clearTimeout(timer.current);
    },
    [courseId, assignmentId, graded]
  );

  function submit(): void {
    setError(null);
    startTransition(async () => {
      const ok = await flush();
      if (!ok) {
        setError("Couldn't save your answers, so nothing was submitted. Check your connection and try again.");
        return;
      }
      // A save may still be draining; wait for it so submit reads the final draft.
      while (inFlight.current) await new Promise((r) => setTimeout(r, 150));
      const res = await submitWorksheet({ courseId, assignmentId });
      if (res.error || !res.result) {
        setError(res.error ?? "Couldn't submit.");
        return;
      }
      setResult(res.result);
      setStale(false);
      setSubmitted(new Date().toISOString());
    });
  }

  function tryAgain(): void {
    setError(null);
    startTransition(async () => {
      const res = await restartWorksheet({ courseId, assignmentId });
      if (res.error || !res.attempt) {
        setError(res.error ?? "Couldn't start a new attempt.");
        return;
      }
      generation.current += 1;
      if (timer.current) clearTimeout(timer.current);
      latest.current = {};
      savedJson.current = "{}";
      queued.current = false;
      setAnswers({});
      setAttempt(res.attempt);
      setResult(null);
      setSubmitted(null);
      setStale(false);
      setStatus("idle");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  const progress = useMemo(() => worksheetProgress(form, answers), [form, answers]);
  const seed = useMemo(() => ({ studentId, assignmentId, attempt }), [studentId, assignmentId, attempt]);
  const indicator =
    status === "saving"
      ? "Saving…"
      : status === "error"
        ? "Couldn't save. Will retry on your next edit."
        : status === "saved" && savedAt
          ? `Saved · ${formatTime(savedAt)}`
          : "";
  const flagsFor = (n: number): boolean[] | undefined => (result && !stale ? result.items[String(n)] : undefined);

  const head = (
    <Card className="print:hidden">
      <CardContent className="flex flex-col gap-4 pt-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Name
            <input
              readOnly
              value={studentName}
              className="h-11 rounded-[10px] border border-border bg-muted px-3 text-[15px] font-medium normal-case tracking-normal text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Date
            <input
              readOnly
              value={today}
              suppressHydrationWarning
              className="h-11 rounded-[10px] border border-border bg-muted px-3 text-[15px] font-medium normal-case tracking-normal text-foreground"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5" aria-live="polite">
            <p className="text-sm font-semibold">
              {progress.answered} of {progress.total} answered
              {attempt > 1 && <span className="ml-2 font-normal text-muted-foreground">Attempt {attempt}</span>}
            </p>
            <div className="h-2 w-full max-w-sm overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.answered} aria-label="Worksheet progress">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress.total ? (progress.answered / progress.total) * 100 : 0}%` }} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span role="status" aria-live="polite" className={"text-xs " + (status === "error" ? "text-destructive" : "text-muted-foreground")}>
              {graded ? "" : indicator}
            </span>
            <div className="flex rounded-[12px] border border-border-strong p-0.5" role="group" aria-label="View">
              <Button type="button" size="sm" variant={view === "fill" ? "default" : "ghost"} onClick={() => setView("fill")} aria-pressed={view === "fill"}>
                <Pencil className="h-3.5 w-3.5" /> Fill in
              </Button>
              <Button type="button" size="sm" variant={view === "print" ? "default" : "ghost"} onClick={() => setView("print")} aria-pressed={view === "print"}>
                <Eye className="h-3.5 w-3.5" /> Printable version
              </Button>
            </div>
          </div>
        </div>
        {!graded && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3 w-3" /> Saved automatically. Your instructor can see your draft.</p>}
      </CardContent>
    </Card>
  );

  if (view === "print") {
    return (
      <div className="flex flex-col gap-4">
        {head}
        <div className="flex justify-end print:hidden"><PrintButton /></div>
        <WorksheetPrint title={title} form={form} answers={answers} studentName={studentName} date={today} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5" onBlurCapture={() => void flush()}>
      {head}
      {form.intro && <p className="text-[15.5px] leading-relaxed text-foreground-soft">{form.intro}</p>}
      {form.leaderRead && (
        <p className="rounded-[12px] bg-primary-soft px-4 py-3 text-[15px]">
          <strong>Leader:</strong> read every prompt aloud. Children answer by tapping, drawing or saying it.
        </p>
      )}
      {form.activities.map((a, n) => {
        const p = activityProgress(a, answers[String(n)]);
        return (
          <Card key={n}>
            <CardHeader className="flex-row items-start justify-between gap-3">
              <CardTitle className="text-lg">
                <span className="mr-2 text-primary-ink">{n + 1}.</span>
                {a.title}
              </CardTitle>
              {p.total > 0 && (
                <Badge variant={p.answered === p.total ? "success" : "outline"} className="shrink-0">
                  {p.answered}/{p.total}
                </Badge>
              )}
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {a.hint && <p className="text-sm italic text-muted-foreground">{a.hint}</p>}
              <ActivityBody
                a={a}
                assignmentId={assignmentId}
                studentId={studentId}
                c={{
                  n,
                  value: answers[String(n)],
                  set: (v) => change(n, v),
                  disabled: graded,
                  seed,
                  flags: flagsFor(n),
                  courseId,
                }}
              />
            </CardContent>
          </Card>
        );
      })}

      {result && result.total > 0 && !graded && (
        <div className="flex items-start gap-3 rounded-[14px] border border-success-ink/20 bg-success-soft px-5 py-4 text-success-ink" role="status">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-display text-xl font-black">
              {result.correct} of {result.total} auto-checked items correct
            </p>
            <p className="text-sm">Open-ended answers are for your instructor to read and grade.</p>
          </div>
        </div>
      )}

      {graded ? (
        <p className="flex items-center gap-2 rounded-[12px] bg-muted px-4 py-3 text-sm text-muted-foreground">
          <Lock className="h-4 w-4" /> Graded. This worksheet is locked.
        </p>
      ) : (
        <div className="flex flex-col gap-3 rounded-[14px] border border-border bg-card px-5 py-4 shadow-card">
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="touch" onClick={submit} disabled={pending || progress.answered === 0}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {submitted ? "Resubmit" : "Submit worksheet"}
            </Button>
            {submitted && (
              <Button type="button" size="touch" variant="outline" onClick={tryAgain} disabled={pending}>
                <RotateCcw className="h-4 w-4" /> Try again
              </Button>
            )}
            <p className="text-sm text-muted-foreground">
              {submitted
                ? `Submitted ${formatShortDateTime(submitted)}${stale ? " (changed since)" : ""}. "Try again" starts a fresh attempt with the answers in a new order.`
                : "You can resubmit until it is graded."}
            </p>
          </div>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
