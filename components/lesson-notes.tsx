// Component: lesson notes.
"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Lock, NotebookPen } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RichTextEditor, type RichTextSnapshot } from "@/components/rich-text/rich-text-editor";
import { saveLessonNote } from "@/lib/actions/notes";
import { formatTime } from "@/lib/utils";
import { NOTE_JSON_MAX_CHARS, NOTE_MAX_CHARS } from "@/lib/notes";

const AUTOSAVE_DEBOUNCE_MS = 1500;

type Status = "idle" | "saving" | "saved" | "error";

/**
 * Private "My notes" panel under the lesson video. Rich-text editor (components/rich-text), debounced autosave plus a
 * save on blur. Open by default on md+; on mobile it sits behind a toggle so it does not push
 * the lesson down. Saves are serialized (one in flight, a follow-up if edited meanwhile).
 */
export function LessonNotes({
  lessonId,
  initialBody,
  initialDoc,
  initialSavedAt,
}: {
  lessonId: string;
  initialBody: string;
  initialDoc: unknown;
  initialSavedAt: string | null;
}): React.ReactElement {
  // The editor is uncontrolled after mount; `snap` is its latest {json, text}, null until an edit.
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<Status>(initialSavedAt ? "saved" : "idle");
  const [savedAt, setSavedAt] = useState<Date | null>(
    initialSavedAt ? new Date(initialSavedAt) : null
  );
  const [open, setOpen] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<RichTextSnapshot | null>(null);
  const savedJson = useRef<string | null>(null);
  const inFlight = useRef(false);
  const queued = useRef(false);

  async function runSave(): Promise<void> {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    if (!latest.current || latest.current.json === savedJson.current) return;
    inFlight.current = true;
    setStatus("saving");
    const snap = latest.current;
    let failed = false;
    try {
      const result = await saveLessonNote({ lessonId, body: snap.text, bodyJson: snap.json });
      failed = Boolean(result?.error);
    } catch {
      failed = true;
    }
    inFlight.current = false;
    if (failed) {
      queued.current = false;
      setStatus("error");
      return;
    }
    savedJson.current = snap.json;
    if (queued.current || latest.current?.json !== snap.json) {
      queued.current = false;
      void runSave();
      return;
    }
    setDirty(false);
    setSavedAt(new Date());
    setStatus("saved");
  }

  function onChange(snapshot: RichTextSnapshot): void {
    latest.current = snapshot;
    setDirty(true);
    setStatus("idle");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void runSave(), AUTOSAVE_DEBOUNCE_MS);
  }

  // Flush a pending edit if the student navigates away within the debounce window.
  useEffect(
    () => () => {
      const snap = latest.current;
      if (timerRef.current && snap && snap.json !== savedJson.current) {
        void saveLessonNote({ lessonId, body: snap.text, bodyJson: snap.json });
      }
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [lessonId]
  );

  const indicator =
    status === "saving"
      ? "Saving…"
      : status === "error"
        ? "Couldn't save. Will retry on your next edit."
        : status === "saved" && savedAt
          ? `Saved · ${formatTime(savedAt)}`
          : dirty
            ? "Unsaved changes"
            : "";

  return (
    <Card className="print:hidden">
      <CardHeader className="max-md:p-0">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="lesson-notes-panel"
          className="focus-ring flex min-h-12 w-full items-center gap-2 rounded-lg px-5 text-left md:hidden"
        >
          <NotebookPen className="h-4 w-4 text-primary-ink" />
          <span className="flex-1 text-base font-semibold">My notes</span>
          <ChevronDown className={"h-4 w-4 transition-transform " + (open ? "rotate-180" : "")} />
        </button>
        <CardTitle className="flex items-center gap-2 text-base max-md:hidden">
          <NotebookPen className="h-4 w-4 text-primary-ink" /> My notes
        </CardTitle>
      </CardHeader>
      <CardContent
        id="lesson-notes-panel"
        className={"flex flex-col gap-2 " + (open ? "" : "max-md:hidden")}
      >
        <RichTextEditor
          id="lesson-notes-body"
          ariaLabel="My notes for this lesson"
          placeholder="Jot down what stands out as you watch…"
          namespace="lms-notes"
          maxJsonChars={NOTE_JSON_MAX_CHARS}
          maxTextChars={NOTE_MAX_CHARS}
          initialDoc={initialDoc}
          initialText={initialBody}
          onChange={onChange}
          onBlur={() => void runSave()}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Lock className="h-3 w-3" /> Private to you. Instructors can&apos;t see your notes.
          </span>
          <span role="status" aria-live="polite" className={status === "error" ? "text-destructive" : ""}>
            {indicator}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
