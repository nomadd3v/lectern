// Component: review card.
"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import {
  BookMarked,
  Check,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Sparkles,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET } from "@/lib/storage-paths";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { canInclude } from "@/lib/quiz-paste-parser";
import { addExcerpt } from "@/lib/actions/excerpts";
import { AssistPanel } from "@/components/ingest/generate-review";
import type { ClassifiedItem } from "@/lib/actions/ingest";
import type { DocumentKind } from "@/lib/ai/provider";

export type ItemUi = {
  selectedType: DocumentKind;
  title: string;
  author: string;
  status: "pending" | "accepting" | "accepted" | "skipped" | "error";
  /** A lazily-fetched lane preview (syllabus/quiz on type override) is in
   *  flight — Accept stays disabled until it lands. */
  previewLoading?: boolean;
  /** Design-pass result for the lesson lane (chunked polishLessonChunk,
   *  concatenated). When set, acceptLesson lands THIS instead of item.text. */
  polishedMd?: string;
  /** Design pass in flight (chunk progress) — Accept stays disabled. */
  polishing?: { done: number; total: number };
  /** Sections the model refused during polish (left as raw text). */
  polishFallbacks?: number;
  /** Condense pass result (study notes from a lecture transcript, chunked
   *  condenseLessonChunk, joined). Mutually exclusive with polishedMd. When
   *  set, acceptLesson lands THIS, and the quiz/worksheet drafts read it
   *  instead of the raw text (so they cover the whole class). */
  condensedMd?: string;
  /** Condense pass in flight (chunk progress) — Accept stays disabled. */
  condensing?: { done: number; total: number };
  /** Sections the model refused during condense (left out of the notes). */
  condenseSkipped?: number;
  /** Mechanical photo extraction (extractIngestImages) in flight. */
  imagesLoading?: boolean;
  /** Activity-page snapshot rendering (renderIngestPages) in flight. */
  pageRendering?: boolean;
  /** Activity-page snapshot failure — shown on the card, retryable. */
  pageRenderError?: string;
  /** Staged image paths the instructor picked to inline into the lesson. */
  selectedImages?: string[];
  message?: string;
  /** Direct links to everything this item created, accumulated per accept. */
  links?: { label: string; href: string }[];
  /** Lanes already accepted for this item — one document can yield several
   *  assets (lesson AND resource AND quiz…), so accepting doesn't settle the
   *  card; it records the lane and stays open for more. */
  acceptedTypes?: DocumentKind[];
  /** "Source is copyrighted (questions only)": blocks the lanes that would put
   *  the source's text in front of students (Lesson, Reading file, Polish).
   *  Questions, quizlets and worksheets generated FROM it stay available.
   *  Defaults ON for PDFs/books. */
  copyrighted?: boolean;
};

const TYPES: { type: DocumentKind; label: string }[] = [
  { type: "lesson", label: "Lesson" },
  { type: "syllabus", label: "Syllabus" },
  { type: "quiz", label: "Quiz / Test" },
  { type: "reading", label: "Reading" },
];

/** Plain-language description of what accepting THIS type will do. An absent
 *  syllabus/quiz preview means the lazy lane fetch is still in flight. */
function effectSummary(item: ClassifiedItem, type: DocumentKind): string {
  if (type === "syllabus") {
    if (!item.previews.syllabus) return "Looking for a lesson schedule…";
    const n = item.previews.syllabus.length;
    return n > 0
      ? `Creates ${n} lesson stub${n === 1 ? "" : "s"} in your outline (titles you already have are skipped).`
      : "No lesson schedule detected — pick another type or skip this one.";
  }
  if (type === "quiz") {
    if (!item.previews.quiz) return "Reading the questions…";
    const qs = item.previews.quiz.questions;
    const includable = qs.filter(canInclude).length;
    const dropped = qs.length - includable;
    const flagged = qs.filter((q) => canInclude(q) && q.confidence === "low").length;
    if (includable === 0) {
      return "No complete questions detected — you'll finish these in the quiz builder.";
    }
    const extras: string[] = [];
    if (flagged > 0) extras.push(`${flagged} flagged to double-check`);
    if (dropped > 0)
      extras.push(`${dropped} need${dropped === 1 ? "s" : ""} finishing in the builder`);
    return `Creates a new quiz with ${includable} question${includable === 1 ? "" : "s"}${
      extras.length ? `, ${extras.join(", ")}` : ""
    }.`;
  }
  if (type === "reading") {
    return "Adds this to your Resources library for students to open.";
  }
  return "Creates one draft lesson you can edit and publish when it's ready.";
}

export function ReviewCard({
  courseId,
  presetKey,
  item,
  state,
  onSetType,
  onSetTitle,
  onSetAuthor,
  onAccept,
  onSkip,
  onPolish,
  onUnpolish,
  onCondense,
  onUncondense,
  onExtractImages,
  onRenderPages,
  onToggleImage,
  onSetCopyrighted,
}: {
  courseId: string;
  /** Curriculum preset chosen for this import (drives quiz, quizlet and worksheet drafts). */
  presetKey?: string;
  item: ClassifiedItem;
  state: ItemUi;
  onSetType: (t: DocumentKind) => void;
  onSetTitle: (t: string) => void;
  onSetAuthor: (a: string) => void;
  onAccept: () => void;
  onSkip: () => void;
  onPolish: () => void;
  onUnpolish: () => void;
  onCondense: () => void;
  onUncondense: () => void;
  onExtractImages: () => void;
  onRenderPages: () => void;
  onToggleImage: (path: string) => void;
  onSetCopyrighted: (v: boolean) => void;
}): React.ReactElement {
  const accepted = state.acceptedTypes ?? [];
  const settled = state.status === "skipped";
  const busy = state.status === "accepting";
  const isReadError = Boolean(item.error);
  const type = state.selectedType;
  const typeAccepted = accepted.includes(type);
  const typeLabel = TYPES.find((t) => t.type === type)?.label ?? type;
  // Model-priced lanes can't accept until their (lazy) preview has landed;
  // a running design pass likewise holds Accept (it would land the raw text).
  const copyrighted = Boolean(state.copyrighted);
  // Lanes that would host the source text for students.
  const hostingBlocked =
    copyrighted &&
    (type === "lesson" || (type === "reading" && item.source === "file"));
  const previewPending =
    Boolean(state.previewLoading) ||
    Boolean(state.polishing) ||
    Boolean(state.condensing) ||
    ((type === "syllabus" || type === "quiz") &&
      item.previews[type] === undefined);

  return (
    <div
      className={cn(
        "rounded-lg border border-border p-4",
        settled && "opacity-60",
        accepted.length > 0 && "border-success/40 bg-success/5"
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {item.source === "url" ? (
            <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-sm font-medium">{item.label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {accepted.map((t) => (
            <Badge key={t} variant="success" className="gap-1">
              <Check className="h-3 w-3" />
              {TYPES.find((x) => x.type === t)?.label ?? t}
            </Badge>
          ))}
          {state.status === "skipped" && <Badge variant="outline">Skipped</Badge>}
          {!settled && item.classification.confidence === "low" && !isReadError && (
            <Badge variant="warning">Please confirm the type</Badge>
          )}
        </div>
      </div>

      {isReadError ? (
        <p className="mt-3 text-sm text-destructive">
          Couldn&apos;t read this one: {state.message ?? item.error}
        </p>
      ) : (
        <>
          {/* type chips */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {TYPES.map((t) => (
              <button
                key={t.type}
                type="button"
                disabled={settled || busy}
                onClick={() => onSetType(t.type)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  type === t.type
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-muted",
                  (settled || busy) && "cursor-not-allowed"
                )}
              >
                {accepted.includes(t.type) ? `${t.label} ✓` : t.label}
              </button>
            ))}
          </div>

          <p className="mt-2 text-xs text-muted-foreground">
            Our guess: <span className="font-medium">{item.classification.kind}</span> —{" "}
            {item.classification.rationale}
          </p>

          {/* copyright gate */}
          <label className="mt-2 flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              className="mt-0.5 accent-[var(--primary)]"
              checked={copyrighted}
              disabled={settled || busy}
              onChange={(e) => onSetCopyrighted(e.target.checked)}
            />
            <span>
              <span className="font-medium">Source is copyrighted (questions only)</span>
              <span className="block text-muted-foreground">
                Books can&apos;t be hosted. With this on, the text can&apos;t become a
                lesson or a Resources file; use it to generate a quiz, knowledge
                check and worksheet instead.
              </span>
            </span>
          </label>
          {hostingBlocked && !settled && (
            <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              Blocked: this source is marked copyrighted, so its text can&apos;t be
              added as a {type === "lesson" ? "lesson" : "Resources file"}. Use
              &ldquo;Draft with AI&rdquo; below for questions or a worksheet, or
              untick the box if you hold the rights.
            </p>
          )}

          {/* effect summary */}
          <p className="mt-3 text-sm">{effectSummary(item, type)}</p>

          {/* per-type detail / inputs */}
          {type === "syllabus" ? (
            (item.previews.syllabus?.length ?? 0) > 0 && (
              <ul className="mt-2 max-h-40 list-disc overflow-y-auto pl-5 text-sm text-muted-foreground">
                {(item.previews.syllabus ?? []).map((l, i) => (
                  <li key={i}>
                    {l.sectionTitle ? (
                      <span className="text-xs uppercase text-muted-foreground/70">
                        {l.sectionTitle} ·{" "}
                      </span>
                    ) : null}
                    {l.title}
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Title
                <Input
                  value={state.title}
                  onChange={(e) => onSetTitle(e.target.value)}
                  disabled={settled || busy}
                />
              </label>
              {type === "reading" && (
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Author (optional)
                  <Input
                    value={state.author}
                    onChange={(e) => onSetAuthor(e.target.value)}
                    disabled={settled || busy}
                    placeholder="e.g. N. T. Wright"
                  />
                </label>
              )}
            </div>
          )}

          {/* Design pass (lesson lane): restructure the extracted text into a
              designed layout — callouts, headings, lifted quizlets — before
              accepting. Structure only, never new content. */}
          {type === "lesson" && item.text.trim().length > 0 && !settled && !copyrighted && (
            <div className="mt-2 flex items-center gap-2">
              {state.polishing ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Polishing the layout ({state.polishing.done}/{state.polishing.total})…
                </span>
              ) : state.polishedMd ? (
                <>
                  <Badge variant="success" className="gap-1">
                    <Sparkles className="h-3 w-3" />
                    Layout polished
                  </Badge>
                  {Boolean(state.polishFallbacks) && (
                    <span className="text-xs text-muted-foreground">
                      {state.polishFallbacks} section
                      {state.polishFallbacks === 1 ? "" : "s"} left as-is
                    </span>
                  )}
                  {state.pageRendering ? (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Snapshotting activity pages…
                    </span>
                  ) : (
                    !(item.images ?? []).some((im) => im.full) && (
                      <button
                        type="button"
                        onClick={onRenderPages}
                        disabled={busy}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Snapshot the activity pages
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={onUnpolish}
                    disabled={busy}
                    className="text-xs font-medium text-muted-foreground hover:underline"
                  >
                    Undo — keep the original text
                  </button>
                </>
              ) : state.condensing ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Condensing into study notes ({state.condensing.done}/{state.condensing.total})…
                </span>
              ) : state.condensedMd ? (
                <>
                  <Badge variant="success" className="gap-1">
                    <Sparkles className="h-3 w-3" />
                    Condensed into study notes
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    About {Math.round(state.condensedMd.length / 1000)}k characters, down from{" "}
                    {Math.round(item.text.length / 1000)}k
                  </span>
                  {Boolean(state.condenseSkipped) && (
                    <span className="text-xs text-amber-700">
                      {state.condenseSkipped} section
                      {state.condenseSkipped === 1 ? "" : "s"} couldn&apos;t be
                      condensed and {state.condenseSkipped === 1 ? "was" : "were"} left out
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={onUncondense}
                    disabled={busy}
                    className="text-xs font-medium text-muted-foreground hover:underline"
                  >
                    Undo — keep the original text
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onPolish}
                    disabled={busy}
                    className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Polish the layout (callouts, headings, quizzes)
                  </button>
                  <span className="text-xs text-muted-foreground">or</span>
                  <button
                    type="button"
                    onClick={onCondense}
                    disabled={busy}
                    className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Condense into study notes
                  </button>
                </>
              )}
            </div>
          )}

          {state.pageRenderError && (
            <p className="mt-1 text-xs text-destructive">
              {state.pageRenderError}
            </p>
          )}

          {/* Mechanical photo picker (PDF lesson lane): extract embedded
              images, pick the ones to inline; they land woven into the
              accepted lesson (after matching page placeholders). */}
          {type === "lesson" &&
            !settled &&
            !copyrighted &&
            item.source === "file" &&
            (item.filename ?? "").toLowerCase().endsWith(".pdf") && (
              <div className="mt-2">
                {item.images ? (
                  <ImagePicker
                    images={item.images}
                    selected={state.selectedImages ?? []}
                    onToggle={onToggleImage}
                    onRetry={onExtractImages}
                    disabled={busy}
                  />
                ) : state.imagesLoading ? (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Reading the photos in this document…
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={onExtractImages}
                    disabled={busy}
                    className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    Show photos from this document
                  </button>
                )}
              </div>
            )}

          {item.source === "url" && (
            <p className="mt-2 text-xs text-amber-700">
              Only import web content you have the right to reuse — check the
              site&apos;s copyright and licensing.
            </p>
          )}

          {/* Reading-lane: save passages from this reading to the excerpt
              library (P3.5). Simple by design — paste a passage, no fancy
              in-preview selection UI. */}
          {state.status !== "skipped" && type === "reading" && (
            <SavePassageAffordance
              courseId={courseId}
              defaultSource={state.title}
            />
          )}

          {/* AI-assist surfaces (P3.6, SIMULATED): draft quizlets (readings) /
              draft graded questions (readings + quizzes). Each lands in a
              review UI before anything is created. */}
          {state.status !== "skipped" &&
            item.text.trim().length > 0 && (
              /* One document can yield several assets — the AI drafts are
                 available on every card, whatever its primary type. */
              <AssistPanel
                courseId={courseId}
                item={item}
                kind={type}
                presetKey={presetKey}
                notesMd={state.condensedMd}
              />
            )}

          {state.message && state.status === "error" && (
            <p className="mt-2 text-sm text-destructive">{state.message}</p>
          )}
          {state.message && state.status !== "error" && accepted.length > 0 && (
            <p className="mt-2 text-sm text-success">{state.message}</p>
          )}

          {!settled && (
            <div className="mt-3 flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={onAccept}
                disabled={busy || typeAccepted || previewPending || hostingBlocked}
              >
                {busy || state.previewLoading ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {busy ? "Adding…" : "Preparing…"}
                  </>
                ) : typeAccepted ? (
                  `Added as ${typeLabel} ✓`
                ) : accepted.length > 0 ? (
                  `Also accept as ${typeLabel}`
                ) : (
                  "Accept"
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={onSkip}
                disabled={busy}
              >
                {accepted.length > 0 ? "Done with this item" : "Skip"}
              </Button>
            </div>
          )}

          {(state.links ?? []).length > 0 && (
            <div className="mt-3 flex flex-col gap-1">
              {(state.links ?? []).map((l) => (
                <Link
                  key={l.href + l.label}
                  href={l.href}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  {l.label}
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Thumbnail grid for staged ingest images. Signed URLs are minted client-side
 *  (staff RLS covers the ingest prefix); selection is a border highlight. */
function ImagePicker({
  images,
  selected,
  onToggle,
  onRetry,
  disabled,
}: {
  images: NonNullable<ClassifiedItem["images"]>;
  selected: string[];
  onToggle: (path: string) => void;
  onRetry: () => void;
  disabled: boolean;
}): React.ReactElement {
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    async function sign(): Promise<void> {
      const supabase = createClient();
      const { data } = await supabase.storage
        .from(STORAGE_BUCKET)
        .createSignedUrls(images.map((im) => im.path), 3600);
      if (cancelled || !data) return;
      const next: Record<string, string> = {};
      for (const row of data) {
        if (row.signedUrl && row.path) next[row.path] = row.signedUrl;
      }
      setUrls(next);
    }
    void sign();
    return () => {
      cancelled = true;
    };
  }, [images]);

  if (images.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No photos big enough to reuse were found in this document.{" "}
        <button
          type="button"
          onClick={onRetry}
          className="font-medium text-primary hover:underline"
        >
          Look again
        </button>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-muted-foreground">
        Tap the photos to include — they&apos;ll be placed in the lesson
        ({selected.length} of {images.length} selected):
      </p>
      <div className="flex flex-wrap gap-2">
        {images.map((im) => {
          const url = urls[im.path];
          const on = selected.includes(im.path);
          return (
            <button
              key={im.path}
              type="button"
              disabled={disabled || !url}
              onClick={() => onToggle(im.path)}
              className={cn(
                "relative h-20 w-20 overflow-hidden rounded-md border-2 bg-muted",
                on ? "border-primary" : "border-border opacity-80 hover:opacity-100"
              )}
              aria-pressed={on}
              aria-label={im.full ? `Full page ${im.page} snapshot` : `Page ${im.page} image`}
            >
              {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={url}
                  alt={`Page ${im.page}`}
                  className={cn("h-full w-full", im.full ? "object-contain bg-card" : "object-cover")}
                />
              ) : (
                <Loader2 className="m-auto h-4 w-4 animate-spin" />
              )}
              <span className="absolute bottom-0 right-0 rounded-tl bg-card/80 px-1 text-[10px]">
                {im.full ? `page ${im.page} ✦` : `p.${im.page}`}
              </span>
              {on && (
                <span className="absolute left-0 top-0 rounded-br bg-primary px-1 text-primary-foreground">
                  <Check className="h-3 w-3" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Reading-lane affordance: paste a passage and save it to the excerpt library
 *  (course_excerpts). Collapsed by default so it never crowds the accept row. */
function SavePassageAffordance({
  courseId,
  defaultSource,
}: {
  courseId: string;
  defaultSource: string;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [source, setSource] = useState(defaultSource);
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save(): void {
    setError(null);
    startTransition(async () => {
      const res = await addExcerpt({
        courseId,
        text,
        source: source.trim() || undefined,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      setText("");
      setSaved((n) => n + 1);
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
      >
        <BookMarked className="h-3.5 w-3.5" />
        Save a passage as an excerpt
        {saved > 0 && (
          <span className="text-muted-foreground">
            ({saved} saved)
          </span>
        )}
      </button>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-3">
      <p className="text-xs font-medium">Save a passage as an excerpt</p>
      <p className="text-xs text-muted-foreground">
        Paste a passage from this reading. It goes to your Saved excerpts library
        below — drop it into any lesson later as an attributed quote.
      </p>
      <Textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste the passage…"
      />
      <Input
        value={source}
        onChange={(e) => setSource(e.target.value)}
        placeholder="Source (optional)"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={pending || !text.trim()}
          onClick={save}
        >
          {pending ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
            </>
          ) : (
            "Save excerpt"
          )}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
        >
          Done{saved > 0 ? ` (${saved} saved)` : ""}
        </Button>
      </div>
    </div>
  );
}
