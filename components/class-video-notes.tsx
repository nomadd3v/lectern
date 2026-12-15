"use client";

// "Draft study notes from class video" card (ADR-007 addendum 2026-12-14).
// Flow: button → Cloudflare captions (started + polled when missing) → the
// same condense pass the Import workbench uses → PREVIEW → Save to lesson
// (Replace/Append, confirmed when the lesson already has content) / Draft quiz
// from these notes (existing draftGradedQuestions + GradedDraftReview →
// acceptQuiz) / Discard. Nothing is written until the instructor saves.

import { useEffect, useRef, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/markdown";
import { GradedDraftReview } from "@/components/ingest/generate-review";
import { runCondense } from "@/components/ingest/condense";
import { composerUnsaved, useComposerUnsaved } from "@/lib/composer-unsaved";
import { classVideoTranscript, saveStudyNotes } from "@/lib/actions/class-video";
import { draftGradedQuestions } from "@/lib/actions/ingest-assist";
import type { ParsedQuestion } from "@/lib/quiz-paste-parser";

const POLL_MS = 15_000;
const POLL_LIMIT_MS = 15 * 60_000;

type Phase =
  | { kind: "idle" }
  | { kind: "generating" }
  | { kind: "condensing"; done: number; total: number }
  | { kind: "preview"; notes: string; skipped?: number; truncated: boolean }
  | { kind: "saved" };

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function ClassVideoNotes({
  courseId,
  lessonId,
  configured,
  hasContent,
  published,
}: {
  courseId: string;
  lessonId: string;
  /** Server-side isCaptionsConfigured(): the card is inert until set. */
  configured: boolean;
  /** The lesson body already has content. */
  hasContent: boolean;
  /** The lesson is visible to students. */
  published: boolean;
}): React.ReactElement {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const cancelled = useRef(false);
  const unsaved = useComposerUnsaved();
  const [confirming, setConfirming] = useState(false);
  const [mode, setMode] = useState<"replace" | "append">("append");
  const [saving, setSaving] = useState(false);
  const [quizBusy, setQuizBusy] = useState(false);
  const [quiz, setQuiz] = useState<{ title: string; questions: ParsedQuestion[]; simulated: boolean } | null>(null);

  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);

  if (!configured) {
    return (
      <p className="text-xs text-muted-foreground">
        Class-video drafting isn&apos;t switched on yet.
      </p>
    );
  }

  const working = phase.kind === "generating" || phase.kind === "condensing";

  async function start(): Promise<void> {
    setError(null);
    setNote(null);
    setQuiz(null);
    setConfirming(false);
    setPhase({ kind: "generating" });
    const startedAt = Date.now();
    let first = true;
    for (;;) {
      const res = await classVideoTranscript({ courseId, lessonId, retryFailed: first });
      first = false;
      if (cancelled.current) return;
      if (res.status === "unconfigured") {
        setPhase({ kind: "idle" });
        setError("Class-video drafting isn't switched on yet.");
        return;
      }
      if (res.status === "error") {
        setPhase({ kind: "idle" });
        setError(res.error);
        return;
      }
      if (res.status === "ready") {
        await condense(res.text, res.truncated);
        return;
      }
      if (Date.now() - startedAt > POLL_LIMIT_MS) {
        setPhase({ kind: "idle" });
        setError(
          "Cloudflare is still generating captions after 15 minutes. Wait a bit, then click the button again; it will pick up where it left off."
        );
        return;
      }
      await sleep(POLL_MS);
      if (cancelled.current) return;
    }
  }

  async function condense(text: string, truncated: boolean): Promise<void> {
    setPhase({ kind: "condensing", done: 0, total: 0 });
    const res = await runCondense(courseId, text, (done, total) => {
      if (!cancelled.current) setPhase({ kind: "condensing", done, total });
    });
    if (cancelled.current) return;
    if (res.error || !res.markdown) {
      setPhase({ kind: "idle" });
      setError(res.error ?? "Couldn't draft study notes.");
      return;
    }
    setPhase({ kind: "preview", notes: res.markdown, skipped: res.skipped, truncated });
  }

  async function draftQuiz(notes: string): Promise<void> {
    setError(null);
    setQuizBusy(true);
    try {
      const res = await draftGradedQuestions({ courseId, text: notes, fromQuiz: false });
      if (res.error || !res.questions || res.questions.length === 0) {
        setError(res.error ?? "No questions could be drafted from these notes.");
        return;
      }
      setQuiz({
        title: res.title ?? "Class quiz",
        questions: res.questions,
        simulated: Boolean(res.simulated),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't draft questions.");
    } finally {
      setQuizBusy(false);
    }
  }

  async function save(notes: string): Promise<void> {
    setError(null);
    if (composerUnsaved()) {
      setError("Save your lesson edits first: the editor above has unsaved changes.");
      return;
    }
    setSaving(true);
    try {
      const res = await saveStudyNotes({
        courseId,
        lessonId,
        notesMd: notes,
        mode,
        confirmExisting: confirming || hasContent ? true : undefined,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.needsConfirmation) {
        setConfirming(true);
        return;
      }
      setPhase({ kind: "saved" });
      // The composer above holds the old body in its own state and would
      // autosave it over the notes on the next edit; reload right away (it was
      // clean when we started). If the user typed during the save, don't
      // discard that: ask them to reload themselves.
      if (composerUnsaved()) {
        setNote("Saved to the lesson. Your newer edits in the editor are still unsaved: let them save, then reload the page to see the notes.");
      } else {
        setNote("Saved to the lesson. Reloading the editor…");
        window.location.reload();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the notes.");
    } finally {
      setSaving(false);
    }
  }

  function discard(): void {
    setPhase({ kind: "idle" });
    setQuiz(null);
    setConfirming(false);
    setError(null);
    setNote(null);
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Turns this class video&apos;s captions into study notes you can review before they go
        anywhere. Nothing is saved until you choose to.
      </p>

      {phase.kind === "idle" && (
        <div>
          <Button type="button" size="sm" variant="outline" onClick={() => void start()}>
            <Sparkles className="h-4 w-4" />
            Draft study notes from this video
          </Button>
        </div>
      )}

      {phase.kind === "generating" && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          Captions are being generated by Cloudflare (a few minutes for a long class)…
        </p>
      )}

      {phase.kind === "condensing" && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          Condensing into study notes
          {phase.total > 0 ? ` (${phase.done}/${phase.total})` : ""}…
        </p>
      )}

      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {note && (
        <p className="text-sm text-success" role="status">
          {note}
        </p>
      )}

      {phase.kind === "preview" && (
        <div className="flex flex-col gap-3">
          {phase.truncated && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
              The transcript was longer than the import limit, so the end of the class is not in
              these notes.
            </p>
          )}
          {Boolean(phase.skipped) && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
              {phase.skipped} section{phase.skipped === 1 ? "" : "s"} couldn&apos;t be condensed and{" "}
              {phase.skipped === 1 ? "was" : "were"} left out. You can run it again.
            </p>
          )}
          <div className="max-h-[28rem] overflow-y-auto rounded-md border border-border bg-card p-3">
            <Markdown>{phase.notes}</Markdown>
          </div>

          {confirming ? (
            <div className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">
                This lesson already has content{published ? " and is visible to students" : ""}.
              </p>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="notes-mode"
                  checked={mode === "append"}
                  onChange={() => setMode("append")}
                />
                Append below the existing content, under a &ldquo;Study notes&rdquo; heading
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="notes-mode"
                  checked={mode === "replace"}
                  onChange={() => setMode("replace")}
                />
                Replace the existing content with these notes
              </label>
              <div className="flex gap-2">
                <Button type="button" size="sm" disabled={saving || unsaved} onClick={() => void save(phase.notes)}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {mode === "replace" ? "Confirm: replace the lesson content" : "Confirm: append the notes"}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                  Back
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={saving || quizBusy || unsaved}
                onClick={() => (hasContent ? setConfirming(true) : void save(phase.notes))}
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save to lesson
              </Button>
              {unsaved && (
                <span className="text-xs text-muted-foreground">
                  Save your lesson edits first.
                </span>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving || quizBusy}
                onClick={() => void draftQuiz(phase.notes)}
              >
                {quizBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Draft quiz from these notes
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={discard}>
                Discard
              </Button>
            </div>
          )}

          {quiz && (
            <GradedDraftReview
              courseId={courseId}
              initialTitle={quiz.title}
              questions={quiz.questions}
              simulated={quiz.simulated}
              onClose={() => setQuiz(null)}
            />
          )}
        </div>
      )}

      {working && (
        <p className="text-xs text-muted-foreground">
          You can leave this page open while it works; closing it stops the drafting.
        </p>
      )}
    </div>
  );
}
