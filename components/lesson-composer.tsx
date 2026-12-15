"use client";

// Authoring-v2 · P2.7 composer shell. Layout follows the accepted design
// record's interactive spec (a design note (not included)
// `vComposer`): a header row (back link, inline title, save indicator,
// Edit/Student-view toggle) above a two-column grid — the editor on the left,
// a narrow right rail with the visibility switch and the files section
// (passed in as `children`, server-rendered by the page) on the right.
//
// Server props (initialTitle/initialContentMd/…) are read ONLY as useState
// initializers — after mount, local state is the source of truth. This
// component and the LessonEditorDynamic it mounts are never given a `key`
// tied to server data (e.g. published_at), so a visibility-toggle
// revalidatePath (which re-fetches the lesson) can't remount the editor and
// silently drop unsaved edits.
//
// Autosave: every title/section/content change marks the doc dirty and
// (re)starts a ~1.5s debounce timer; the timer fires autosaveLesson. A failed
// save keeps dirty=true — the beforeunload guard stays armed and the NEXT
// edit's debounce retries automatically — plus surfaces an explicit "Couldn't
// save" state with a manual retry button (never silently reverts to "Saved").
//
// Known gaps (see build report): (1) beforeunload guards tab-close/reload/
// external nav but NOT in-app <Link> navigation, and the debounce timer is
// cleared on unmount — a fast Link-away while dirty can lose the last few
// keystrokes; the task asked for beforeunload specifically, so this is
// flagged for the chrome-p1 matrix rather than over-built here. (2) the
// visibility toggle is optimistic and does not roll back on a thrown
// setLessonVisibility (DB-error-only path) — rare, flagged in the report.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Eye, Loader2, Pencil, Sparkles } from "lucide-react";
import { LessonEditorDynamic } from "@/components/editor/lesson-editor-dynamic";
import { Markdown } from "@/components/markdown";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { runPolish } from "@/components/ingest/polish";
import { setComposerUnsaved } from "@/lib/composer-unsaved";
import { autosaveLesson, setLessonVisibility } from "@/lib/actions/lessons";
import { cn } from "@/lib/utils";

const AUTOSAVE_DEBOUNCE_MS = 1500;

type SaveStatus = "idle" | "saving" | "saved" | "error";

export function LessonComposer({
  courseId,
  lessonId,
  initialTitle,
  initialSectionTitle,
  initialContentMd,
  initialPublishedAt,
  storageImageMap,
  children,
}: {
  courseId: string;
  lessonId: string;
  initialTitle: string;
  initialSectionTitle: string | null;
  initialContentMd: string;
  initialPublishedAt: string | null;
  storageImageMap: Record<string, string>;
  /** The files rail (upload + link form), server-rendered by the page and
   *  slotted into the right column beside the editor, mockup-v2 style. */
  children?: React.ReactNode;
}): React.ReactElement {
  const [title, setTitle] = useState(initialTitle);
  const [sectionTitle, setSectionTitle] = useState(initialSectionTitle ?? "");
  const [contentMd, setContentMd] = useState(initialContentMd);
  const [visible, setVisible] = useState(initialPublishedAt !== null);
  const [visibilityPending, setVisibilityPending] = useState(false);
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [dirty, setDirty] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Latest values, read inside the debounced save so it never closes over a
  // stale render.
  const latest = useRef({ title, sectionTitle, contentMd });
  latest.current = { title, sectionTitle, contentMd };
  // Saves are serialized (QA 2026-07-19): overlapping autosaveLesson calls
  // could land out of order server-side, so an older payload might win. One
  // save in flight at a time; edits during a save chain a follow-up.
  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);
  // Ref mirror of `dirty` for the unmount flush (state is unreadable there).
  const dirtyRef = useRef(false);

  function scheduleSave() {
    setDirty(true);
    dirtyRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(runSave, AUTOSAVE_DEBOUNCE_MS);
  }

  async function runSave() {
    if (inFlightRef.current) {
      queuedRef.current = true;
      return;
    }
    inFlightRef.current = true;
    setStatus("saving");
    const snap = { ...latest.current };
    const result = await autosaveLesson({
      courseId,
      lessonId,
      title: snap.title,
      sectionTitle: snap.sectionTitle,
      contentMd: snap.contentMd,
    });
    inFlightRef.current = false;
    if (result.error) {
      queuedRef.current = false;
      setStatus("error");
      // dirty stays true: beforeunload keeps guarding and the next edit's
      // debounce will retry.
      return;
    }
    const cur = latest.current;
    const stale =
      cur.title !== snap.title ||
      cur.sectionTitle !== snap.sectionTitle ||
      cur.contentMd !== snap.contentMd;
    if (queuedRef.current || stale) {
      // Newer content arrived while saving — save it now, don't report clean.
      queuedRef.current = false;
      void runSave();
      return;
    }
    setStatus("saved");
    setDirty(false);
    dirtyRef.current = false;
  }

  function retryNow() {
    if (timerRef.current) clearTimeout(timerRef.current);
    void runSave();
  }

  // Tell the class-video notes card (lib/composer-unsaved.ts) whether a write
  // from outside this editor would race an autosave.
  useEffect(() => {
    setComposerUnsaved(dirty || status === "saving");
    return () => setComposerUnsaved(false);
  }, [dirty, status]);

  // beforeunload guard: while anything is unsaved OR a save is in flight
  // (closing during the in-flight window could still lose the write).
  useEffect(() => {
    if (!dirty && status !== "saving") return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, status]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      // In-app <Link> nav never fires beforeunload — flush a dirty doc
      // fire-and-forget so the last keystrokes aren't dropped with the timer.
      if (dirtyRef.current && !inFlightRef.current) {
        const { title: t, sectionTitle: s, contentMd: c } = latest.current;
        void autosaveLesson({
          courseId,
          lessonId,
          title: t,
          sectionTitle: s,
          contentMd: c,
        });
      }
    };
    // courseId/lessonId are route-stable for this mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggleVisibility() {
    const prev = visible;
    const next = !visible;
    setVisibilityPending(true);
    setVisible(next); // optimistic
    const fd = new FormData();
    fd.set("courseId", courseId);
    fd.set("lessonId", lessonId);
    fd.set("visible", String(next));
    try {
      await setLessonVisibility(fd);
    } catch {
      setVisible(prev); // roll back on a thrown (DB-error) failure
    } finally {
      setVisibilityPending(false);
    }
  }

  function resolveStorageImage(path: string): string | null {
    return storageImageMap[path] ?? null;
  }

  // --- design pass (a design note (not included)) --------------------
  // Chunked polish over the CURRENT content; on success the editor content is
  // deliberately replaced (epoch key remount) and autosave picks it up. Edits
  // made while the pass runs always win — the result is discarded, never a
  // user keystroke.
  const [polishing, setPolishing] = useState<{ done: number; total: number } | null>(null);
  const [polishError, setPolishError] = useState<string | null>(null);
  const [polishNote, setPolishNote] = useState<string | null>(null);
  const prePolishRef = useRef<string | null>(null);
  // Editor remount control: `editorMd` + `editorEpoch` change ONLY on
  // deliberate content replacement (polish / undo-polish). Server props still
  // never remount the editor — the no-key invariant above is preserved.
  const [editorMd, setEditorMd] = useState(initialContentMd);
  const [editorEpoch, setEditorEpoch] = useState(0);

  function replaceContent(md: string): void {
    setContentMd(md);
    setEditorMd(md);
    setEditorEpoch((e) => e + 1);
    scheduleSave();
  }

  async function polishLayout(): Promise<void> {
    if (polishing) return;
    setPolishError(null);
    setPolishNote(null);
    const source = latest.current.contentMd;
    if (!source.trim()) return;
    const res = await runPolish(courseId, source, (done, total) =>
      setPolishing({ done, total })
    );
    setPolishing(null);
    if (res.error || !res.markdown) {
      setPolishError(res.error ?? "The design pass failed — your lesson is untouched.");
      return;
    }
    if (latest.current.contentMd !== source) {
      setPolishError("You edited while the polish ran — your edits are kept. Try again when you're done.");
      return;
    }
    prePolishRef.current = source;
    if (res.fallbacks) {
      setPolishNote(
        `${res.fallbacks} section${res.fallbacks === 1 ? "" : "s"} left as-is (the AI skipped ${res.fallbacks === 1 ? "it" : "them"}).`
      );
    }
    replaceContent(res.markdown);
  }

  function undoPolish(): void {
    if (prePolishRef.current === null) return;
    replaceContent(prePolishRef.current);
    prePolishRef.current = null;
  }

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={`/courses/${courseId}/manage/lessons`}
        className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to outline
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="composer-title" className="sr-only">
            Lesson title
          </Label>
          <Input
            id="composer-title"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              scheduleSave();
            }}
            placeholder="Untitled lesson"
            className="h-11 border-0 px-0 text-xl font-bold shadow-none focus-visible:ring-0"
          />
        </div>
        <SaveIndicator status={status} onRetry={retryNow} />
        {polishing ? (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Polishing ({polishing.done}/{polishing.total})…
          </span>
        ) : prePolishRef.current !== null ? (
          <button
            type="button"
            onClick={undoPolish}
            className="text-xs font-medium text-muted-foreground hover:underline"
          >
            Undo polish
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void polishLayout()}
            disabled={!contentMd.trim()}
            className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline disabled:opacity-50"
            title="Restructure this lesson into callouts, headings, and quizzes — content unchanged"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Polish layout
          </button>
        )}
        <div className="flex items-center gap-1 rounded-md bg-muted p-1">
          <button
            type="button"
            onClick={() => setMode("edit")}
            className={cn(
              "flex items-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium",
              mode === "edit" ? "bg-card shadow-sm" : "text-muted-foreground"
            )}
          >
            <Pencil className="h-3.5 w-3.5" /> Edit
          </button>
          <button
            type="button"
            onClick={() => setMode("preview")}
            className={cn(
              "flex items-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium",
              mode === "preview" ? "bg-card shadow-sm" : "text-muted-foreground"
            )}
          >
            <Eye className="h-3.5 w-3.5" /> Student view
          </button>
        </div>
      </div>

      <Input
        value={sectionTitle}
        onChange={(e) => {
          setSectionTitle(e.target.value);
          scheduleSave();
        }}
        placeholder="Section header (optional — e.g. Unit 1: The Pentateuch)"
        className="h-8 max-w-sm text-xs text-muted-foreground"
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {mode === "edit" ? (
            <>
              {polishError && (
                <p className="mb-2 text-xs text-destructive" role="alert">
                  {polishError}
                </p>
              )}
              {polishNote && (
                <p className="mb-2 text-xs text-muted-foreground">{polishNote}</p>
              )}
              <LessonEditorDynamic
                key={editorEpoch}
                initialMd={editorMd}
                courseId={courseId}
                lessonId={lessonId}
                resolveStorageImage={resolveStorageImage}
                onChange={(md) => {
                  setContentMd(md);
                  scheduleSave();
                }}
              />
            </>
          ) : (
            <div className="rounded-lg border border-border p-4">
              {contentMd.trim() ? (
                <Markdown resolveStorageImage={resolveStorageImage}>{contentMd}</Markdown>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing to show yet.</p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <div className="rounded-lg border border-border p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">
                  {visible ? "Visible to students" : "Draft"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {visible
                    ? "Enrolled students can read this lesson"
                    : "Keep off while you're still writing"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={visible}
                aria-label="Visible to students"
                disabled={visibilityPending}
                onClick={toggleVisibility}
                className={cn(
                  "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50",
                  visible ? "bg-primary" : "bg-muted-foreground/30"
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-card shadow-sm transition-transform",
                    visible && "translate-x-5"
                  )}
                />
              </button>
            </div>
          </div>

          {children}
        </div>
      </div>
    </div>
  );
}

function SaveIndicator({
  status,
  onRetry,
}: {
  status: SaveStatus;
  onRetry: () => void;
}): React.ReactElement | null {
  if (status === "idle") return null;
  if (status === "saving") {
    return <span className="text-xs text-muted-foreground">Saving…</span>;
  }
  if (status === "error") {
    return (
      <span className="flex items-center gap-2 text-xs text-destructive">
        Couldn&apos;t save
        <button type="button" onClick={onRetry} className="underline">
          Retry
        </button>
      </span>
    );
  }
  return <span className="text-xs text-muted-foreground">Saved</span>;
}
