// Component: import workbench.
"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2, Upload, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET, ingestPath } from "@/lib/storage-paths";
import {
  classifyIngestItem,
  extractIngestImages,
  previewIngestLane,
  renderIngestPages,
  type ClassifiedItem,
} from "@/lib/actions/ingest";
import { runPolish } from "@/components/ingest/polish";
import { runCondense } from "@/components/ingest/condense";
import { placeholderPages } from "@/lib/ingest/weave-images";
import { ReviewCard, type ItemUi } from "@/components/ingest/review-card";
import type { DocumentKind } from "@/lib/ai/provider";

// crypto.randomUUID exists only in secure contexts (https/localhost) — plain
// http over the tailnet (phone testing) lacks it. These are client-side
// review-queue keys only, so a non-crypto fallback is fine.
const newItemId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const MAX_BYTES = 50 * 1024 * 1024;
const ACCEPT = ".docx,.pdf,.txt,.md,.markdown";
const ALLOWED_EXT = new Set(["docx", "pdf", "txt", "md", "markdown"]);
// Parallel classify calls. Each item is its own serverless invocation (bounded
// duration); 3-wide keeps a big batch moving without tripping API rate limits.
const CLASSIFY_CONCURRENCY = 3;

/** Client-side metadata we keep for file items (for the reading lane's row). */
type FileMeta = { mimeType: string; sizeBytes: number };

type Phase = "intake" | "working" | "review";

/** One intake item as handed to the per-item classify action. */
type IntakeItem = Parameters<typeof classifyIngestItem>[0]["item"];

/** Degraded card for an item whose classify CALL failed (network, function
 *  timeout) — mirrors the server's per-item degradation shape. */
function callFailedItem(intake: IntakeItem, message: string): ClassifiedItem {
  const label =
    intake.source === "file" ? intake.filename : intake.title?.trim() || intake.url;
  return {
    id: intake.id,
    source: intake.source,
    label,
    filename: intake.source === "file" ? intake.filename : undefined,
    storagePath: intake.source === "file" ? intake.storagePath : undefined,
    url: intake.source === "url" ? intake.url : undefined,
    classification: {
      kind: "lesson",
      confidence: "low",
      rationale: "Could not sort this one — see the error below.",
    },
    text: intake.source === "url" ? intake.markdown : "",
    previews: { reading: { title: label }, lesson: { title: label } },
    error: message,
  };
}

/**
 * The Import tab (P3.3). Batch intake (multi-file + URL list) → PER-ITEM
 * classify calls (each its own server invocation, so serverless duration caps
 * bound one document, not the batch) → a client-held review queue. Every item
 * is Accept/Skip-gated; NOTHING lands without an explicit accept (locked
 * decision 6). Review state lives here in component state — no jobs table.
 */
export type PresetOption = { key: string; label: string; summary: string };

export function ImportWorkbench({
  courseId,
  presets,
  defaultPresetKey,
}: {
  courseId: string;
  presets: PresetOption[];
  /** The course's effective preset (course setting, else tenant default). */
  defaultPresetKey: string;
}): React.ReactElement {
  const [presetKey, setPresetKey] = useState(defaultPresetKey);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [urlText, setUrlText] = useState("");
  const [phase, setPhase] = useState<Phase>("intake");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [items, setItems] = useState<ClassifiedItem[]>([]);
  const [ui, setUi] = useState<Record<string, ItemUi>>({});
  const [fileMeta, setFileMeta] = useState<Record<string, FileMeta>>({});
  const [simulated, setSimulated] = useState(false);
  const [, startTransition] = useTransition();

  function handlePickFiles(e: React.ChangeEvent<HTMLInputElement>): void {
    const picked = Array.from(e.target.files ?? []);
    setError(null);
    const kept: File[] = [];
    for (const f of picked) {
      const ext = f.name.toLowerCase().split(".").pop() ?? "";
      if (!ALLOWED_EXT.has(ext)) {
        setError(`"${f.name}" is not a supported file type (Word, PDF, or text).`);
        continue;
      }
      if (f.size > MAX_BYTES) {
        setError(`"${f.name}" is larger than 50 MB.`);
        continue;
      }
      kept.push(f);
    }
    setFiles((prev) => [...prev, ...kept]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeFile(idx: number): void {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  const urlList = urlText
    .split("\n")
    .map((u) => u.trim())
    .filter(Boolean);

  async function handleClassify(): Promise<void> {
    setError(null);
    if (files.length === 0 && urlList.length === 0) {
      setError("Add at least one file or web link first.");
      return;
    }
    setPhase("working");

    try {
      const supabase = createClient();
      const batch: IntakeItem[] = [];
      const nextFileMeta: Record<string, FileMeta> = {};

      // 1. Upload files browser→Storage (mirrors MaterialUpload); the server
      //    reads them back FROM Storage in the classify pass.
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setProgress(`Uploading ${file.name} (${i + 1}/${files.length})…`);
        const path = ingestPath(courseId, file.name);
        const { error: upErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(path, file, { contentType: file.type || undefined });
        if (upErr) {
          setError(`Upload failed for "${file.name}": ${upErr.message}`);
          setPhase("intake");
          return;
        }
        const id = newItemId();
        nextFileMeta[id] = {
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
        };
        batch.push({
          source: "file",
          id,
          storagePath: path,
          filename: file.name,
          mimeType: file.type || undefined,
        });
      }

      // 2. Fetch each URL through the SSRF-hardened route (its contract:
      //    POST { courseId, url } → { title?, markdown?, error? }).
      for (let i = 0; i < urlList.length; i++) {
        const url = urlList[i];
        setProgress(`Fetching ${url} (${i + 1}/${urlList.length})…`);
        let res: Response;
        try {
          res = await fetch("/api/ingest/fetch-url", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ courseId, url }),
          });
        } catch {
          setError(`Could not reach "${url}".`);
          setPhase("intake");
          return;
        }
        const body = (await res.json().catch(() => null)) as {
          title?: string;
          markdown?: string;
          error?: string;
        } | null;
        if (!res.ok || !body?.markdown) {
          setError(`"${url}": ${body?.error ?? `request failed (${res.status})`}`);
          setPhase("intake");
          return;
        }
        batch.push({
          source: "url",
          id: newItemId(),
          url,
          title: body.title,
          markdown: body.markdown,
        });
      }

      // 3. Per-item classify calls, CLASSIFY_CONCURRENCY-wide. A failed CALL
      //    (network, timeout) degrades that one card — never the whole run.
      let done = 0;
      setProgress(`Sorting your content (0/${batch.length})…`);
      const classified: ClassifiedItem[] = new Array(batch.length);
      let anySimulated = false;
      let cursor = 0;
      async function worker(): Promise<void> {
        while (cursor < batch.length) {
          const at = cursor++;
          const intake = batch[at];
          try {
            const res = await classifyIngestItem({ courseId, item: intake });
            classified[at] = res.item ?? callFailedItem(intake, res.error ?? "Classification failed.");
            anySimulated ||= Boolean(res.simulated);
          } catch (e) {
            classified[at] = callFailedItem(
              intake,
              e instanceof Error ? e.message : "Classification failed."
            );
          }
          done++;
          setProgress(`Sorting your content (${done}/${batch.length})…`);
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(CLASSIFY_CONCURRENCY, batch.length) }, worker)
      );

      const nextUi: Record<string, ItemUi> = {};
      for (const it of classified) {
        const kind = it.classification.kind;
        nextUi[it.id] = {
          selectedType: kind,
          title: initialTitle(it, kind),
          author: it.previews.reading.author ?? "",
          // PDFs/books default to copyrighted: questions only.
          copyrighted:
            it.source === "file" &&
            /\.(pdf|epub|mobi)$/i.test(it.filename ?? ""),
          status: it.error ? "error" : "pending",
          message: it.error,
        };
      }
      setItems(classified);
      setUi(nextUi);
      setFileMeta(nextFileMeta);
      setSimulated(anySimulated);
      setPhase("review");
      setProgress("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setPhase("intake");
    }
  }

  function patchUi(id: string, patch: Partial<ItemUi>): void {
    setUi((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  function setType(id: string, type: DocumentKind): void {
    const item = items.find((i) => i.id === id);
    patchUi(id, {
      selectedType: type,
      title: item ? initialTitle(item, type) : ui[id]?.title,
    });
    // Lazy lane preview (classify computed only the classified lane's): an
    // override to syllabus/quiz fetches that lane once and caches it on the
    // item. previewLoading gates Accept in the card meanwhile.
    if (
      item &&
      (type === "syllabus" || type === "quiz") &&
      item.previews[type] === undefined &&
      item.text.trim().length > 0 &&
      !ui[id]?.previewLoading
    ) {
      patchUi(id, { previewLoading: true, status: "pending", message: undefined });
      void previewIngestLane({ courseId, lane: type, text: item.text }).then(
        (res) => {
          if (res.error || (!res.syllabus && !res.quiz)) {
            // Re-clicking the type chip retries the fetch.
            patchUi(id, {
              previewLoading: false,
              status: "error",
              message: res.error ?? "Preview failed — click the type again to retry.",
            });
            return;
          }
          setItems((prev) =>
            prev.map((it) =>
              it.id === id
                ? {
                    ...it,
                    previews: {
                      ...it.previews,
                      ...(res.syllabus ? { syllabus: res.syllabus } : {}),
                      ...(res.quiz ? { quiz: res.quiz } : {}),
                    },
                  }
                : it
            )
          );
          // Quiz previews carry the extracted title — reseed only if the
          // instructor hasn't typed over the fallback meanwhile.
          patchUi(id, { previewLoading: false });
          if (type === "quiz" && res.quiz) {
            const fallback = item.previews.lesson.title;
            setUi((prev) => {
              const cur = prev[id];
              if (!cur || cur.selectedType !== "quiz" || cur.title !== fallback)
                return prev;
              return { ...prev, [id]: { ...cur, title: res.quiz!.title } };
            });
          }
        }
      );
    }
  }

  /** Design pass (a design note (not included)): chunked runPolish; a
   *  failure leaves the card on the raw text, nothing partial. */
  async function polishOne(item: ClassifiedItem): Promise<void> {
    const state = ui[item.id];
    if (!state || state.polishing || state.polishedMd || state.condensing || state.condensedMd) return;
    patchUi(item.id, { message: undefined });
    const res = await runPolish(courseId, item.text, (done, total) =>
      patchUi(item.id, { polishing: { done, total } })
    );
    if (res.error || !res.markdown) {
      patchUi(item.id, {
        polishing: undefined,
        status: "error",
        message: res.error ?? "The design pass failed — the original text is untouched.",
      });
      return;
    }
    patchUi(item.id, {
      polishing: undefined,
      status: "pending",
      polishedMd: res.markdown,
      polishFallbacks: res.fallbacks || undefined,
    });

    // Printed-activity rail: the polish placeholdered "see page N" for games
    // it couldn't restore from text — render THOSE pages as full snapshots
    // and pre-select them, so accepting places each one under its placeholder.
    await renderActivityPages(item, res.markdown);
  }

  /** Condense pass (study notes from a lecture transcript): chunked
   *  runCondense; a failure leaves the card on the raw text, nothing partial.
   *  Mutually exclusive with polish. */
  async function condenseOne(item: ClassifiedItem): Promise<void> {
    const state = ui[item.id];
    if (!state || state.polishing || state.polishedMd || state.condensing || state.condensedMd) {
      return;
    }
    patchUi(item.id, { message: undefined });
    const res = await runCondense(
      courseId,
      item.text,
      (done, total) => patchUi(item.id, { condensing: { done, total } }),
      presetKey
    );
    if (res.error || !res.markdown) {
      patchUi(item.id, {
        condensing: undefined,
        status: "error",
        message: res.error ?? "The condense pass failed — the original text is untouched.",
      });
      return;
    }
    patchUi(item.id, {
      condensing: undefined,
      status: "pending",
      condensedMd: res.markdown,
      condenseSkipped: res.skipped,
    });
  }

  /** Render the placeholder pages as full snapshots, merge into the picker
   *  pre-selected. Errors SURFACE on the card (a silently-swallowed failure
   *  cost a whole accept — live 2026-07-21); the "Snapshot activity pages"
   *  button retries. */
  async function renderActivityPages(item: ClassifiedItem, polishedMd: string): Promise<void> {
    const pages = placeholderPages(polishedMd);
    if (pages.length === 0 || !item.storagePath || !item.filename?.toLowerCase().endsWith(".pdf")) {
      return;
    }
    patchUi(item.id, { pageRenderError: undefined, pageRendering: true });
    let rendered: Awaited<ReturnType<typeof renderIngestPages>>;
    try {
      rendered = await renderIngestPages({
        courseId,
        storagePath: item.storagePath,
        filename: item.filename,
        pages,
      });
    } catch (e) {
      rendered = { error: e instanceof Error ? e.message : "page rendering failed" };
    }
    if (rendered.error || !rendered.images?.length) {
      patchUi(item.id, {
        pageRendering: false,
        pageRenderError:
          rendered.error ?? "Couldn't snapshot the activity pages — try again.",
      });
      return;
    }
    const pageImages = rendered.images;
    setItems((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              images: [
                ...(it.images ?? []).filter(
                  (im) => !pageImages.some((r) => r.path === im.path)
                ),
                ...pageImages,
              ].sort((a, b) => a.page - b.page),
            }
          : it
      )
    );
    setUi((prev) => {
      const cur = prev[item.id];
      const sel = new Set(cur.selectedImages ?? []);
      for (const r of pageImages) sel.add(r.path);
      return {
        ...prev,
        [item.id]: { ...cur, selectedImages: [...sel], pageRendering: false },
      };
    });
  }

  /** Mechanical photo extraction (lazy — only when the picker is opened).
   *  An EMPTY previous result may be retried ("Look again"). */
  async function extractImagesFor(item: ClassifiedItem): Promise<void> {
    const state = ui[item.id];
    if (!state || state.imagesLoading || item.images?.length || !item.storagePath || !item.filename) return;
    patchUi(item.id, { imagesLoading: true });
    let res: Awaited<ReturnType<typeof extractIngestImages>>;
    try {
      res = await extractIngestImages({
        courseId,
        storagePath: item.storagePath,
        filename: item.filename,
      });
    } catch (e) {
      res = { error: e instanceof Error ? e.message : "image extraction failed" };
    }
    if (res.error || !res.images) {
      patchUi(item.id, {
        imagesLoading: false,
        message: res.error ?? "Couldn't read the photos from this file.",
        status: "error",
      });
      return;
    }
    const images = res.images;
    // Merge, don't replace — full-page renders may have landed while the
    // extraction ran (or is being retried).
    setItems((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              images: [
                ...(it.images ?? []).filter(
                  (im) => im.full && !images.some((n) => n.path === im.path)
                ),
                ...images,
              ].sort((a, b) => a.page - b.page),
            }
          : it
      )
    );
    patchUi(item.id, { imagesLoading: false });
  }

  async function acceptOne(item: ClassifiedItem): Promise<void> {
    const state = ui[item.id];
    if (!state || state.status === "accepting" || state.status === "skipped") return;
    if (state.previewLoading || state.polishing || state.condensing) return;
    // One document, many assets: a lane already accepted is a no-op; other
    // lanes stay available (the card never settles on accept).
    if (state.acceptedTypes?.includes(state.selectedType)) return;
    patchUi(item.id, { status: "accepting", message: undefined });
    const { runAccept } = await import("@/components/ingest/accept");
    const outcome = await runAccept(courseId, item, state, fileMeta[item.id]);
    setUi((prev) => {
      const cur = prev[item.id];
      const merged = [...(cur.links ?? [])];
      for (const l of outcome.links ?? []) {
        if (!merged.some((m) => m.href === l.href)) merged.push(l);
      }
      return {
        ...prev,
        [item.id]: {
          ...cur,
          status: outcome.ok ? "pending" : "error",
          message: outcome.message,
          links: merged,
          // Set semantics: a double-accept race must not append the same lane
          // twice (dup React keys on the badges — live 2026-07-20).
          acceptedTypes:
            outcome.ok && !cur.acceptedTypes?.includes(cur.selectedType)
              ? [...(cur.acceptedTypes ?? []), cur.selectedType]
              : cur.acceptedTypes,
        },
      };
    });
  }

  function acceptAll(): void {
    startTransition(async () => {
      for (const item of items) {
        const state = ui[item.id];
        if (!state || state.status !== "pending") continue;
        if (state.acceptedTypes?.includes(state.selectedType)) continue;
        await acceptOne(item);
      }
    });
  }

  function reset(): void {
    setFiles([]);
    setUrlText("");
    setItems([]);
    setUi({});
    setFileMeta({});
    setError(null);
    setPhase("intake");
  }

  const pendingCount = items.filter((i) => {
    const s = ui[i.id];
    return s && s.status === "pending" && !(s.acceptedTypes?.length);
  }).length;

  if (phase === "review") {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">
              Review {items.length} item{items.length === 1 ? "" : "s"}
            </p>
            {simulated && (
              <Badge variant="warning" className="gap-1">
                <Sparkles className="h-3 w-3" />
                Simulated AI — deterministic preview
              </Badge>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={acceptAll}
              disabled={pendingCount === 0}
            >
              Accept all ({pendingCount})
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={reset}>
              Start over
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Nothing is added to your course until you accept it. Change the type on
          any card if we guessed wrong.
        </p>
        <div className="flex flex-col gap-3">
          {items.map((item) => (
            <ReviewCard
              key={item.id}
              courseId={courseId}
              presetKey={presetKey}
              item={item}
              state={ui[item.id]}
              onSetType={(t) => setType(item.id, t)}
              onSetTitle={(t) => patchUi(item.id, { title: t })}
              onSetAuthor={(a) => patchUi(item.id, { author: a })}
              onSetCopyrighted={(v) => patchUi(item.id, { copyrighted: v })}
              onAccept={() => acceptOne(item)}
              onSkip={() => patchUi(item.id, { status: "skipped" })}
              onPolish={() => polishOne(item)}
              onUnpolish={() => patchUi(item.id, { polishedMd: undefined })}
              onCondense={() => condenseOne(item)}
              onUncondense={() =>
                patchUi(item.id, { condensedMd: undefined, condenseSkipped: undefined })
              }
              onExtractImages={() => extractImagesFor(item)}
              onRenderPages={() => {
                const st = ui[item.id];
                if (st?.polishedMd) void renderActivityPages(item, st.polishedMd);
              }}
              onToggleImage={(path) =>
                setUi((prev) => {
                  const cur = prev[item.id];
                  const sel = cur.selectedImages ?? [];
                  return {
                    ...prev,
                    [item.id]: {
                      ...cur,
                      selectedImages: sel.includes(path)
                        ? sel.filter((p) => p !== path)
                        : [...sel, path],
                    },
                  };
                })
              }
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Curriculum preset: pre-selected from the course; applies to the quizzes, quizlets and
          worksheets drafted from this import. */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="curriculum-preset" className="text-sm font-semibold">
          Curriculum preset
        </label>
        <select
          id="curriculum-preset"
          value={presetKey}
          onChange={(e) => setPresetKey(e.target.value)}
          className="h-9 w-full max-w-sm rounded-md border border-input bg-card px-3 text-sm"
        >
          {presets.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
              {p.key === defaultPresetKey ? " (course default)" : ""}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">
          {presets.find((p) => p.key === presetKey)?.summary} Sets the audience, reading level,
          quiz style and worksheet activities for anything drafted from this import.
        </p>
      </div>

      {/* Files */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Files</p>
        <p className="text-xs text-muted-foreground">
          Word (.docx), PDF, or plain text / Markdown. Up to 50 MB each.
        </p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={handlePickFiles}
        />
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => fileInputRef.current?.click()}
          disabled={phase === "working"}
        >
          <Upload className="h-4 w-4" />
          Choose files
        </Button>
        {files.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm">
            {files.map((f, i) => (
              <li
                key={`${f.name}-${i}`}
                className="flex items-center justify-between rounded-md border border-border px-3 py-1.5"
              >
                <span className="truncate">{f.name}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => removeFile(i)}
                  disabled={phase === "working"}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* URLs */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Web links</p>
        <p className="text-xs text-muted-foreground">
          One URL per line (https:// only). We read the main article text.
        </p>
        <Textarea
          rows={3}
          value={urlText}
          onChange={(e) => setUrlText(e.target.value)}
          placeholder={"https://example.com/reading\nhttps://example.com/syllabus"}
          disabled={phase === "working"}
        />
      </div>

      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button type="button" onClick={handleClassify} disabled={phase === "working"}>
          {phase === "working" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Working…
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              Sort my content
            </>
          )}
        </Button>
        {phase === "working" && progress && (
          <span className="text-xs text-muted-foreground">{progress}</span>
        )}
      </div>
    </div>
  );
}

/** Seed the editable title from the classified type's preview. A quiz preview
 *  not yet lazily loaded falls back to the (pure) lesson title. */
function initialTitle(item: ClassifiedItem, kind: DocumentKind): string {
  if (kind === "quiz") return item.previews.quiz?.title ?? item.previews.lesson.title;
  if (kind === "reading") return item.previews.reading.title;
  return item.previews.lesson.title;
}
