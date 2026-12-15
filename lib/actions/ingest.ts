"use server";

// Ingestion: extract, classify, polish/condense, preview and image lanes.
// The accept lanes live in ingest-accept.ts; the AI-assist and worksheet lanes in ingest-assist.ts.
// ---------------------------------------------------------------------------
// Every export re-gates `requireCourseInstructor` and zod-validates its input,
// per the repo mutation contract (ADR-002). Nothing here lands content
// without an explicit instructor Accept in the review UI (locked decision 6):
// the CLIENT holds the review state and calls the accept lanes with the exact
// artifact the instructor reviewed — the human-approved artifact is
// authoritative (we do NOT re-run the AI at accept time and second-guess them).
//
// AI is reached ONLY through getProvider() (the API lane is
// metered, see ADR-007). Serialization is ONLY through lib/editor. Storage
// paths are ONLY from lib/storage-paths. Soft-delete posture (ADR-002) is
// untouched: no `.delete()` here.
//
// VERCEL LIMITS POSTURE (2026-07-20): classification is PER-ITEM (the client
// drives the loop) so one function invocation never fans out over a whole
// batch — a 20-item batch of sequential model calls blows any serverless
// duration cap. AI previews are LAZY: classify computes only the classified

import { z } from "zod";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getProvider } from "@/lib/ai/provider";
import { TEXT_CAP } from "@/lib/ai/limits";
import { ModelOutputError, ModelRefusalError } from "@/lib/ai/model-tasks";
import { collapseRepeatedSubdivisions } from "@/lib/ai/preprocess";
import { readIngestFile } from "@/lib/ingest/read-from-storage";
import { extractDocx } from "@/lib/ingest/extract-docx";
import { extractPdf } from "@/lib/ingest/extract-pdf";
import { extractPdfImages } from "@/lib/ingest/extract-pdf-images";
import { renderPdfPages } from "@/lib/ingest/render-pdf-pages";
import { STORAGE_BUCKET, ingestImagePath } from "@/lib/storage-paths";
import { parse } from "@/lib/editor/parse";
import { serialize } from "@/lib/editor/serialize";
import type { Classification, ExtractedQuiz, SyllabusLesson } from "@/lib/ai/provider";
import { guarded, budgetMessage, presetFor } from "@/lib/actions/ingest-shared";

// ── text extraction ─────────────────────────────────────────────────────────

/** Pick the extractor by extension; txt/md are decoded as-is. */
async function extractStoredText(
  courseId: string,
  storagePath: string,
  filename: string
): Promise<string> {
  const buffer = await readIngestFile(courseId, storagePath);
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (ext === "docx") return (await extractDocx(buffer)).markdown;
  if (ext === "pdf") return (await extractPdf(buffer)).markdown;
  if (ext === "txt" || ext === "md" || ext === "markdown") {
    return buffer.toString("utf8").trim();
  }
  throw new Error(`unsupported file type: .${ext || "unknown"}`);
}

const extractSchema = z.object({
  courseId: z.uuid(),
  storagePath: z.string().min(1),
  filename: z.string().min(1),
});

/**
 * Read an uploaded ingest file FROM Storage and extract its text/markdown. The
 * classify pass calls this per file; the browser uploaded the bytes to the
 * `ingest/{courseId}/` prefix first (readIngestFile re-validates that prefix).
 */
export async function extractIngestText(input: {
  courseId: string;
  storagePath: string;
  filename: string;
}): Promise<{ text?: string; error?: string }> {
  const parsed = extractSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  if (!parsed.data.storagePath.startsWith(`ingest/${parsed.data.courseId}/`)) {
    return { error: "Storage path is not in this course's import folder" };
  }
  try {
    const text = await extractStoredText(
      parsed.data.courseId,
      parsed.data.storagePath,
      parsed.data.filename
    );
    return { text };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "extraction failed" };
  }
}

// ── classify pass (per-item) ────────────────────────────────────────────────

// Echo/upload cap for document text. Matches acceptSyllabus's sourceText cap;
// keeps a worst-case classify response (text + previews) far under Vercel's
// 4.5 MB function-response limit and accept/preview request bodies under the
// server-action body limit. Model input is clamped harder (60k) at prompt
// build, so nothing past this cap could reach the AI anyway.
// (TEXT_CAP lives in lib/ai/limits.ts so non-action modules can share it.)

// One intake item as the client hands it to the classify pass. Files carry a
// Storage path (server extracts); URLs carry the markdown the fetch-url route
// already produced (client-held per locked decision 6).
const classifyItemSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("file"),
    id: z.string().min(1),
    storagePath: z.string().min(1),
    filename: z.string().min(1),
    mimeType: z.string().optional(),
  }),
  z.object({
    source: z.literal("url"),
    id: z.string().min(1),
    url: z.url(),
    title: z.string().optional(),
    markdown: z.string().max(TEXT_CAP),
  }),
]);

const classifyOneSchema = z.object({
  courseId: z.uuid(),
  item: classifyItemSchema,
});

export type ClassifiedItem = {
  id: string;
  source: "file" | "url";
  /** Display name: filename for files, page title/url for links. */
  label: string;
  filename?: string;
  storagePath?: string;
  url?: string;
  classification: Classification;
  /** The extracted text/markdown (clamped to TEXT_CAP) — also the lesson-lane
   *  payload. */
  text: string;
  /** Accept-lane previews. reading/lesson are pure title derivations (always
   *  present); syllabus/quiz cost a model call each, so classify computes only
   *  the CLASSIFIED lane's — a type override loads the other lane lazily via
   *  previewIngestLane (ADR-007 cost posture + duration bound). */
  previews: {
    syllabus?: SyllabusLesson[];
    quiz?: ExtractedQuiz;
    reading: { title: string; author?: string };
    lesson: { title: string };
  };
  /** Staged images from extractIngestImages (lazy — populated client-side
   *  when the instructor opens the photo picker). */
  images?: IngestImage[];
  error?: string;
};

/** Reading/lesson default title from a filename or page title. */
function defaultTitle(item: { filename?: string; title?: string; url?: string }): string {
  if (item.title && item.title.trim()) return item.title.trim();
  if (item.filename) {
    const stem = item.filename.replace(/\.[^./\\]+$/, "").replace(/[_-]+/g, " ").trim();
    if (stem) return stem;
  }
  return item.url ?? "Imported document";
}

/** A degraded (unreadable / AI-failed) item as a low-confidence lesson card —
 *  the batch UI shows the error on this card while other items proceed. */
function errorItem(
  item: z.infer<typeof classifyItemSchema>,
  label: string,
  text: string,
  rationale: string,
  error: unknown,
  fallback: string
): ClassifiedItem {
  return {
    id: item.id,
    source: item.source,
    label,
    filename: item.source === "file" ? item.filename : undefined,
    storagePath: item.source === "file" ? item.storagePath : undefined,
    url: item.source === "url" ? item.url : undefined,
    classification: { kind: "lesson", confidence: "low", rationale },
    text,
    previews: {
      reading: { title: defaultTitle(item) },
      lesson: { title: defaultTitle(item) },
    },
    error: error instanceof Error ? error.message : fallback,
  };
}

/**
 * Classify ONE intake item: resolve text (files from Storage, urls from the
 * passed markdown), classify it, and compute the CLASSIFIED lane's preview
 * only (syllabus/quiz cost a model call; reading/lesson are pure titles). The
 * client loops the batch — one item per invocation keeps each serverless call
 * inside the duration cap regardless of batch size, and per-item failures
 * (provider error, timeout) degrade one card instead of the whole run.
 */
export async function classifyIngestItem(input: {
  courseId: string;
  item: z.infer<typeof classifyItemSchema>;
}): Promise<{ item?: ClassifiedItem; simulated?: boolean; error?: string }> {
  const parsed = classifyOneSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const { provider, simulated } = getProvider();
  const item = parsed.data.item;
  const label =
    item.source === "file" ? item.filename : item.title?.trim() || item.url;

  let text: string;
  try {
    if (item.source === "file") {
      if (!item.storagePath.startsWith(`ingest/${parsed.data.courseId}/`)) {
        throw new Error("Storage path is not in this course's import folder");
      }
      text = (
        await extractStoredText(parsed.data.courseId, item.storagePath, item.filename)
      ).slice(0, TEXT_CAP);
    } else {
      text = item.markdown;
    }
  } catch (e) {
    return {
      item: errorItem(
        item,
        label,
        "",
        "Could not read this file — see the error below.",
        e,
        "extraction failed"
      ),
      simulated,
    };
  }

  try {
    return await guarded("classify", parsed.data.courseId, text.length, simulated, async () => {
      const classification = await provider.classifyDocument({
        filename: item.source === "file" ? item.filename : undefined,
        mimeType: item.source === "file" ? item.mimeType : "text/html",
        text,
      });
      // Only the classified lane's model-priced preview; the review UI fetches
      // the other lane on type override via previewIngestLane.
      let syllabus: SyllabusLesson[] | undefined;
      let quiz: ExtractedQuiz | undefined;
      if (classification.kind === "syllabus") {
        // Provider-agnostic guard: a sessions-as-titles syllabus shape would be
        // destroyed by accept-side title dedupe — collapse it to one lesson per
        // week/section before the instructor ever reviews it.
        syllabus = collapseRepeatedSubdivisions(
          (await provider.structureSyllabus(text)).lessons
        );
      } else if (classification.kind === "quiz") {
        quiz = await provider.extractQuizFromText(text);
      }
      // PDFs carry no title: use the model's bibliographic read when it has one.
      const title = classification.title?.trim() || defaultTitle(item);
      return {
        item: {
          id: item.id,
          source: item.source,
          label,
          filename: item.source === "file" ? item.filename : undefined,
          storagePath: item.source === "file" ? item.storagePath : undefined,
          url: item.source === "url" ? item.url : undefined,
          classification,
          text,
          previews: {
            syllabus,
            quiz,
            reading: { title, author: classification.author?.trim() || undefined },
            lesson: { title },
          },
        },
        simulated,
      };
    });
  } catch (e) {
    return {
      item: errorItem(
        item,
        label,
        text,
        "The AI couldn't process this one — see the error below.",
        e,
        "AI processing failed"
      ),
      simulated,
    };
  }
}

const polishChunkSchema = z.object({
  courseId: z.uuid(),
  // One designChunks() chunk (~8k target) — the cap is slack for the splitter's
  // hard-split worst case, not an invitation to send whole documents.
  chunk: z.string().min(1).max(24_000),
});

/**
 * Design-pass over ONE chunk (a design note (not included)): the
 * provider restructures the chunk into the editor dialect (structure, don't
 * invent), and the result is round-tripped through parse→serialize so the
 * stored form is normalized and proven to load. The client drives the chunk
 * loop (same serverless posture as per-item classify) and concatenates.
 */
export async function polishLessonChunk(input: {
  courseId: string;
  chunk: string;
}): Promise<{
  markdown?: string;
  simulated?: boolean;
  /** The model refused this chunk (stochastic) or returned unusable blocks —
   *  markdown is the RAW chunk, normalized, so the polish can proceed with
   *  this section left as-is. */
  fallback?: boolean;
  error?: string;
}> {
  const parsed = polishChunkSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const { provider, simulated } = getProvider();
  try {
    const { markdown } = await guarded(
      "polish-chunk",
      parsed.data.courseId,
      parsed.data.chunk.length,
      simulated,
      () => provider.designLesson(parsed.data.chunk)
    );
    return { markdown: serialize(parse(markdown)), simulated };
  } catch (e) {
    // Refused (stochastic) or unusable output (bad JSON blocks) — either way
    // the safe degradation is the same: keep this section as-is so one bad
    // chunk can't abort the whole polish run.
    if (e instanceof ModelRefusalError || e instanceof ModelOutputError) {
      return { markdown: serialize(parse(parsed.data.chunk)), simulated, fallback: true };
    }
    return { error: e instanceof Error ? e.message : "The design pass failed." };
  }
}

const condenseChunkSchema = z.object({
  courseId: z.uuid(),
  // One condense chunk (components/ingest/condense.ts, ~6k target); slack for
  // the splitter's worst case.
  chunk: z.string().min(1).max(24_000),
  presetKey: z.string().max(40).nullish(),
});

/**
 * Condense ONE chunk of a lecture transcript into study notes (summarize, don't
 * invent). Same shape as polishLessonChunk; the client drives the chunk loop
 * (components/ingest/condense.ts) under the task name `condense-chunk`. The
 * result is round-tripped parse→serialize so the stored form provably loads.
 * `empty` = the chunk held nothing substantive (housekeeping); `skipped` = the
 * model refused / returned unusable output for this chunk — the client leaves
 * it out and says so, rather than pasting raw transcript into study notes.
 */
export async function condenseLessonChunk(input: {
  courseId: string;
  chunk: string;
  presetKey?: string | null;
}): Promise<{
  markdown?: string;
  empty?: boolean;
  skipped?: boolean;
  simulated?: boolean;
  error?: string;
}> {
  const parsed = condenseChunkSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const { provider, simulated } = getProvider();
  const preset = parsed.data.presetKey
    ? await presetFor(parsed.data.courseId, parsed.data.presetKey)
    : undefined;
  try {
    const { markdown } = await guarded(
      "condense-chunk",
      parsed.data.courseId,
      parsed.data.chunk.length,
      simulated,
      () => provider.condenseChunk(parsed.data.chunk, preset)
    );
    if (!markdown.trim()) return { empty: true, simulated };
    return { markdown: serialize(parse(markdown)), simulated };
  } catch (e) {
    if (e instanceof ModelRefusalError || e instanceof ModelOutputError) {
      return { skipped: true, simulated };
    }
    return { error: budgetMessage(e) ?? (e instanceof Error ? e.message : "The condense pass failed.") };
  }
}

const previewLaneSchema = z.object({
  courseId: z.uuid(),
  lane: z.enum(["syllabus", "quiz"]),
  text: z.string().min(1).max(TEXT_CAP),
});

/**
 * Compute ONE lane's model-priced preview for a type override in the review
 * UI (lazy counterpart to classifyIngestItem's classified-lane-only posture).
 * The client passes back the text it already holds (locked decision 6 — the
 * reviewed artifact is client-held), capped at TEXT_CAP.
 */
export async function previewIngestLane(input: {
  courseId: string;
  lane: "syllabus" | "quiz";
  text: string;
}): Promise<{
  syllabus?: SyllabusLesson[];
  quiz?: ExtractedQuiz;
  simulated?: boolean;
  error?: string;
}> {
  const parsed = previewLaneSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const { provider, simulated } = getProvider();
  try {
    return await guarded(
      `preview-${parsed.data.lane}`,
      parsed.data.courseId,
      parsed.data.text.length,
      simulated,
      async () => {
        if (parsed.data.lane === "syllabus") {
          const syllabus = collapseRepeatedSubdivisions(
            (await provider.structureSyllabus(parsed.data.text)).lessons
          );
          return { syllabus, simulated };
        }
        const quiz = await provider.extractQuizFromText(parsed.data.text);
        return { quiz, simulated };
      }
    );
  } catch (e) {
    return { error: e instanceof Error ? e.message : "AI processing failed" };
  }
}

// ── mechanical image extraction (no model) ──────────────────────────────────

const extractImagesSchema = z.object({
  courseId: z.uuid(),
  storagePath: z.string().min(1),
  filename: z.string().min(1),
});

export type IngestImage = {
  /** Staged path under ingest/{courseId}/images/ (staff-only). */
  path: string;
  page: number;
  width: number;
  height: number;
  /** True for a whole-page render (the printed-activity rail) as opposed to
   *  an embedded image object. */
  full?: boolean;
};

/**
 * Extract embedded images from an ingest PDF and stage them under the
 * course's ingest images prefix (content-hash keyed, upsert — idempotent on
 * re-extraction). LAZY: runs only when the instructor opens the photo picker,
 * so ordinary classifies never pay the extraction/upload cost. Mechanical
 * only — no model call.
 */
export async function extractIngestImages(input: {
  courseId: string;
  storagePath: string;
  filename: string;
}): Promise<{ images?: IngestImage[]; error?: string }> {
  const parsed = extractImagesSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  if (!parsed.data.storagePath.startsWith(`ingest/${parsed.data.courseId}/`)) {
    return { error: "Storage path is not in this course's import folder" };
  }
  if (!parsed.data.filename.toLowerCase().endsWith(".pdf")) {
    return { images: [] };
  }

  let extracted;
  try {
    const buffer = await readIngestFile(parsed.data.courseId, parsed.data.storagePath);
    extracted = await extractPdfImages(buffer);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "image extraction failed" };
  }

  const supabase = await createClient();
  const images: IngestImage[] = [];
  // Per-image upload failures skip that image — photos are an enhancement,
  // never the reason a whole extraction fails. NO upsert: ADR-002 removed
  // storage UPDATE policies, so re-staging an existing object is DENIED —
  // but paths are content-hash keyed, so "already exists" IS success (live
  // failure 2026-07-21: a re-extraction 409'd all 60 images into an empty
  // picker).
  await Promise.all(
    extracted.map(async (im) => {
      const path = ingestImagePath(parsed.data.courseId, im.hash);
      const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, im.png, { contentType: "image/png" });
      if (!error || /already exists/i.test(error.message)) {
        images.push({ path, page: im.page, width: im.width, height: im.height });
      }
    })
  );
  images.sort((a, b) => a.page - b.page || a.path.localeCompare(b.path));
  return { images };
}

const renderPagesSchema = z.object({
  courseId: z.uuid(),
  storagePath: z.string().min(1),
  filename: z.string().min(1),
  // Generous bound — renderPdfPages itself caps how many actually render
  // (MAX_PAGES). A hard low max here silently killed the whole call when a
  // 30-day workbook placeholdered 13 pages (live 2026-07-21).
  pages: z.array(z.number().int().positive().max(2000)).min(1).max(100),
});

/**
 * Render specific PDF pages to full-page PNGs and stage them like extracted
 * images (mechanical, no model). The printed-activity rail: game/worksheet
 * content is vector+text with no embedded bitmap, so the page render is the
 * only faithful image — the client calls this for the pages the design pass
 * placeholdered ("see page N") and pre-selects the results in the picker.
 */
export async function renderIngestPages(input: {
  courseId: string;
  storagePath: string;
  filename: string;
  pages: number[];
}): Promise<{ images?: IngestImage[]; error?: string }> {
  const parsed = renderPagesSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  if (!parsed.data.storagePath.startsWith(`ingest/${parsed.data.courseId}/`)) {
    return { error: "Storage path is not in this course's import folder" };
  }
  if (!parsed.data.filename.toLowerCase().endsWith(".pdf")) {
    return { images: [] };
  }

  let rendered;
  try {
    const buffer = await readIngestFile(parsed.data.courseId, parsed.data.storagePath);
    rendered = await renderPdfPages(buffer, parsed.data.pages);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "page rendering failed" };
  }

  const supabase = await createClient();
  const images: IngestImage[] = [];
  // NO upsert — same ADR-002 posture as extractIngestImages: hash-keyed
  // paths mean "already exists" is success.
  await Promise.all(
    rendered.map(async (r) => {
      const path = ingestImagePath(parsed.data.courseId, `page-${r.page}-${r.hash}`);
      const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, r.png, { contentType: "image/png" });
      if (!error || /already exists/i.test(error.message)) {
        images.push({ path, page: r.page, width: r.width, height: r.height, full: true });
      }
    })
  );
  images.sort((a, b) => a.page - b.page);
  return { images };
}
