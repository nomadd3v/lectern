"use server";

// Authoring-v2 · Phase 3 · Ingestion classify + accept lanes (P3.3/P3.4).
// ---------------------------------------------------------------------------
// Every export re-gates `requireCourseInstructor` and zod-validates its input,
// per the repo mutation contract (CLAUDE.md). Nothing here lands content
// without an explicit instructor Accept in the review UI (locked decision 6):
// the CLIENT holds the review state and calls the accept lanes with the exact
// artifact the instructor reviewed — the human-approved artifact is
// authoritative (we do NOT re-run the AI at accept time and second-guess them).
//
// AI is reached ONLY through getProvider() (GATE B open — the API lane is
// metered, see ADR-007). Serialization is ONLY through lib/editor. Storage
// paths are ONLY from lib/storage-paths. Soft-delete posture (ADR-002) is
// untouched: no `.delete()` here.
//
// VERCEL LIMITS POSTURE (2026-07-20): classification is PER-ITEM (the client
// drives the loop) so one function invocation never fans out over a whole
// batch — a 20-item batch of sequential model calls blows any serverless
// duration cap. AI previews are LAZY: classify computes only the classified
// lane's preview; a type override fetches the other lane via
// previewIngestLane. Echoed/uploaded text is clamped to TEXT_CAP so responses
// stay under Vercel's 4.5 MB function-response limit and requests under the
// server-action body limit.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getProvider } from "@/lib/ai/provider";
import { AiBudgetError, withAiBudget } from "@/lib/ai/spend-guard";
import { TEXT_CAP } from "@/lib/ai/limits";
import { parseActivities, renderWorksheet, type Worksheet } from "@/lib/curriculum/worksheet";
import type { Json } from "@/lib/supabase/types";
import { buildForm } from "@/lib/curriculum/worksheet-form";
import { isPresetKey, resolvePreset } from "@/lib/curriculum/presets";
import { ModelOutputError, ModelRefusalError } from "@/lib/ai/model-tasks";
import { collapseRepeatedSubdivisions } from "@/lib/ai/preprocess";
import { readIngestFile } from "@/lib/ingest/read-from-storage";
import { extractDocx } from "@/lib/ingest/extract-docx";
import { extractPdf } from "@/lib/ingest/extract-pdf";
import { extractPdfImages } from "@/lib/ingest/extract-pdf-images";
import { renderPdfPages } from "@/lib/ingest/render-pdf-pages";
import { weaveImages, type WeaveImage } from "@/lib/ingest/weave-images";
import {
  STORAGE_BUCKET,
  ingestImagePath,
  materialPath,
  resourcePath,
  sanitizeFilename,
} from "@/lib/storage-paths";
import { parse } from "@/lib/editor/parse";
import { serialize } from "@/lib/editor/serialize";
import { addQuestionsBatch } from "@/lib/actions/quizzes";
import { canInclude, type ParsedQuestion } from "@/lib/quiz-paste-parser";
import type { Block, Quizlet } from "@/lib/editor/blocks";
import type {
  Classification,
  ExtractedQuiz,
  SyllabusLesson,
} from "@/lib/ai/provider";

/** Run an AI-backed step under the spend guard (input cap, daily call cap,
 *  usage log — lib/ai/spend-guard.ts). Throws AiBudgetError when over budget. */
async function guarded<T>(
  task: string,
  courseId: string,
  inputChars: number,
  simulated: boolean,
  fn: () => Promise<T>
): Promise<T> {
  const supabase = await createClient();
  return withAiBudget(supabase, { task, courseId, inputChars, simulated }, fn);
}

function budgetMessage(e: unknown): string | null {
  return e instanceof AiBudgetError ? e.message : null;
}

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

// ── accept lanes ────────────────────────────────────────────────────────────

const acceptSyllabusSchema = z.object({
  courseId: z.uuid(),
  lessons: z
    .array(
      z.object({
        title: z.string().trim().min(1),
        sectionTitle: z.string().trim().max(200).optional(),
      })
    )
    .min(1, "No lessons to add"),
  sourceText: z.string().max(200_000).optional(),
});

/**
 * Accept a reviewed syllabus: insert the instructor-approved lesson list as
 * DRAFT stubs (published_at null, empty content). We TAKE the reviewed list —
 * review-gating means what the instructor saw and approved is authoritative;
 * we do not re-run structureSyllabus and override them.
 *
 * Dedupe by case-insensitive trimmed title against existing non-deleted
 * lessons AND within the accepted list itself (two "Week 1"s collapse to one).
 * sort_order continues from the course's current max.
 */
export async function acceptSyllabus(input: {
  courseId: string;
  lessons: { title: string; sectionTitle?: string }[];
  /** The source document text — each stub is seeded with its own slice
   *  (title line → next title line) so "Week 3" arrives carrying the
   *  syllabus's Week-3 description instead of an empty page. */
  sourceText?: string;
}): Promise<{ error?: string; added?: number; skipped?: number }> {
  const parsed = acceptSyllabusSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  // Deterministic per-lesson content slices from the source document.
  const source = parsed.data.sourceText ?? "";
  const lowerSource = source.toLowerCase();
  const titlePositions = parsed.data.lessons
    .map((l) => ({ title: l.title.trim(), idx: lowerSource.indexOf(l.title.trim().toLowerCase()) }))
    .filter((p) => p.idx >= 0)
    .sort((a, b) => a.idx - b.idx);
  const sliceFor = (title: string): string => {
    const at = titlePositions.findIndex((p) => p.title === title.trim());
    if (at === -1) return "";
    const start = source.indexOf("\n", titlePositions[at].idx);
    if (start === -1) return "";
    const end =
      at + 1 < titlePositions.length ? titlePositions[at + 1].idx : source.length;
    return source.slice(start + 1, end).trim().slice(0, 4_000);
  };

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("lessons")
    .select("title, sort_order")
    .eq("course_id", parsed.data.courseId);

  const seen = new Set(
    (existing ?? []).map((l) => l.title.trim().toLowerCase())
  );
  let nextSort =
    (existing ?? []).reduce((max, l) => Math.max(max, l.sort_order), 0) + 1;

  const rows: {
    course_id: string;
    title: string;
    section_title: string | null;
    content_md: string;
    published_at: null;
    sort_order: number;
  }[] = [];
  let skipped = 0;
  for (const lesson of parsed.data.lessons) {
    const key = lesson.title.trim().toLowerCase();
    if (seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    rows.push({
      course_id: parsed.data.courseId,
      title: lesson.title.trim(),
      section_title: lesson.sectionTitle?.trim() || null,
      content_md: sliceFor(lesson.title),
      published_at: null,
      sort_order: nextSort++,
    });
  }

  if (rows.length === 0) {
    return { added: 0, skipped };
  }

  const { error } = await supabase.from("lessons").insert(rows);
  if (error) return { error: error.message };

  revalidatePath(`/courses/${parsed.data.courseId}/manage/lessons`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage`);
  return { added: rows.length, skipped };
}

const acceptQuizSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Quiz needs a title"),
  questions: z
    .array(
      z.object({
        prompt: z.string().trim().min(1),
        kind: z.enum(["multiple_choice", "true_false"]),
        options: z.array(z.string().trim().min(1)).min(2),
        correctIndex: z.number().int(),
        confidence: z.enum(["high", "low"]).optional(),
        reasons: z.array(z.string()).optional(),
      })
    )
    .min(1, "No questions to add"),
});

/**
 * Accept a reviewed quiz: create the quiz row (mirrors createQuiz's insert —
 * the action itself redirects, so we inline the insert) then write questions
 * through the SAME secure path as the builder via addQuestionsBatch
 * (quiz_questions + quiz_options + staff-only quiz_answers, locked decision 5).
 *
 * Only rows that `canInclude` (≥2 options and a resolved correct answer) are
 * inserted — addQuestionsBatch's zod requires correctIndex ≥ 0, so an
 * unresolved (-1) row would fail the WHOLE batch. Low-confidence-but-includable
 * rows DO insert (the review UI flagged them); rows that can't be inserted are
 * reported as `dropped` so the instructor can finish them in the builder.
 * Returns quizId for the "review in builder" link.
 */
export async function acceptQuiz(input: {
  courseId: string;
  title: string;
  questions: ParsedQuestion[];
}): Promise<{
  error?: string;
  quizId?: string;
  inserted?: number;
  dropped?: number;
  duplicate?: boolean;
}> {
  const parsed = acceptQuizSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const includable = parsed.data.questions.filter((q) =>
    canInclude({ ...q, confidence: q.confidence ?? "high", reasons: q.reasons ?? [] })
  );
  const dropped = parsed.data.questions.length - includable.length;
  if (includable.length === 0) {
    return {
      error:
        "None of these questions have a clear correct answer yet — open them in the quiz builder to finish.",
    };
  }

  const supabase = await createClient();
  // Reload-dup-accept guard (QA 2026-07-19): the review state is client-only,
  // so accepting again after a reload must not mint a second quiz. A live
  // same-title quiz in this course counts as already accepted.
  const { data: existing } = await supabase
    .from("quizzes")
    .select("id")
    .eq("course_id", parsed.data.courseId)
    .eq("title", parsed.data.title)
    .limit(1)
    .maybeSingle();
  if (existing) {
    return { quizId: existing.id, inserted: 0, dropped: 0, duplicate: true };
  }

  // Draft first (ADR-009): the instructor reviews attempt limit + questions in
  // the builder and publishes deliberately — nothing is student-visible yet.
  const { data: quiz, error: quizError } = await supabase
    .from("quizzes")
    .insert({
      course_id: parsed.data.courseId,
      title: parsed.data.title,
      description: "",
      attempt_limit: 1,
      published_at: null,
    })
    .select("id")
    .single();
  if (quizError) return { error: quizError.message };

  const result = await addQuestionsBatch({
    courseId: parsed.data.courseId,
    quizId: quiz.id,
    questions: includable.map((q) => ({
      prompt: q.prompt,
      kind: q.kind,
      options: q.options,
      correctIndex: q.correctIndex,
    })),
  });
  if (result.error) return { error: result.error, quizId: quiz.id };

  revalidatePath(`/courses/${parsed.data.courseId}/manage/quizzes`);
  return { quizId: quiz.id, inserted: result.inserted ?? includable.length, dropped };
}

const acceptReadingSchema = z
  .object({
    courseId: z.uuid(),
    title: z.string().trim().min(1, "Reading needs a title"),
    author: z.string().trim().max(200).optional(),
    storagePath: z.string().min(1).optional(),
    url: z.url().optional(),
    filename: z.string().optional(),
    mimeType: z.string().optional(),
    sizeBytes: z.number().int().nonnegative().optional(),
    /** Source is copyrighted (questions only): files can't be hosted. */
    copyrighted: z.boolean().optional(),
  })
  .refine((v) => !!v.storagePath || !!v.url, {
    message: "A reading needs either an uploaded file or a URL",
  });

/**
 * Accept a reviewed reading into the course Resources library (course_resources
 * row, mirroring addResourceLink / addResourceFile).
 *
 * URL readings → a `link` row (no storage). File readings → we re-materialize
 * the object under `resources/{courseId}/`: read the ingest bytes via
 * readIngestFile (its prefix check is already e2e-covered) and re-upload them
 * with the proven browser→Storage `upload` primitive. Server↔Storage byte
 * transfer doesn't hit the Vercel request-body limit (that governs request
 * bodies, not Storage I/O). This matters because students get NO access to the
 * `ingest/` prefix (migration 012) but DO get SELECT on `resources/`
 * (migration 005) — a reading they can't open would be a half-built lane. The
 * ingest original is left in place (no delete, ADR-002).
 */
export async function acceptReading(input: {
  courseId: string;
  title: string;
  author?: string;
  storagePath?: string;
  url?: string;
  filename?: string;
  mimeType?: string;
  sizeBytes?: number;
  copyrighted?: boolean;
}): Promise<{ error?: string; duplicate?: boolean }> {
  const parsed = acceptReadingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  // Books can't be hosted: a copyrighted source never
  // becomes a student-visible file. A plain link to it is not hosting.
  if (parsed.data.copyrighted && parsed.data.storagePath) {
    return {
      error:
        "This source is marked copyrighted (questions only), so the file can't be added to the course Resources. Generate questions or a worksheet from it instead.",
    };
  }
  const supabase = await createClient();

  // Reload-dup-accept guard: a live same-title resource of the same kind in
  // this course counts as already accepted (review state is client-only).
  const dupKind = parsed.data.url && !parsed.data.storagePath ? "link" : "file";
  const { data: existing } = await supabase
    .from("course_resources")
    .select("id")
    .eq("course_id", parsed.data.courseId)
    .eq("kind", dupKind)
    .eq("title", parsed.data.title)
    .limit(1)
    .maybeSingle();
  if (existing) return { duplicate: true };

  if (parsed.data.url && !parsed.data.storagePath) {
    const { error } = await supabase.from("course_resources").insert({
      course_id: parsed.data.courseId,
      kind: "link",
      title: parsed.data.title,
      author: parsed.data.author?.trim() || null,
      url: parsed.data.url,
    });
    if (error) return { error: error.message };
  } else {
    const ingestPathValue = parsed.data.storagePath!;
    if (!ingestPathValue.startsWith(`ingest/${parsed.data.courseId}/`)) {
      return { error: "Storage path is not in this course's import folder" };
    }
    const filename =
      parsed.data.filename ||
      sanitizeFilename(ingestPathValue.split("/").pop() ?? "reading");
    const destPath = resourcePath(parsed.data.courseId, filename);
    let bytes: Buffer;
    try {
      bytes = await readIngestFile(parsed.data.courseId, ingestPathValue);
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Could not read the file" };
    }
    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(destPath, bytes, {
        contentType: parsed.data.mimeType || "application/octet-stream",
      });
    if (uploadError) return { error: uploadError.message };

    const { error } = await supabase.from("course_resources").insert({
      course_id: parsed.data.courseId,
      kind: "file",
      title: parsed.data.title,
      author: parsed.data.author?.trim() || null,
      storage_path: destPath,
      mime_type: parsed.data.mimeType || "application/octet-stream",
      size_bytes: parsed.data.sizeBytes ?? bytes.byteLength,
    });
    if (error) return { error: error.message };
  }

  revalidatePath(`/courses/${parsed.data.courseId}/resources`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage/resources`);
  return {};
}

const acceptLessonSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Lesson needs a title"),
  // Same cap as the classify echo — an uncapped body would hit the
  // server-action body limit before zod ever saw it.
  markdown: z.string().max(TEXT_CAP),
  // Instructor-selected staged ingest images to inline (paths re-validated
  // against this course's ingest prefix below).
  images: z
    .array(
      z.object({
        path: z.string().min(1),
        page: z.number().int().positive().optional(),
        alt: z.string().max(200).optional(),
      })
    )
    .max(40)
    .optional(),
});

/**
 * Accept reviewed content as ONE draft lesson. The markdown is round-tripped
 * through the block editor (parse → serialize) so it is validated to load and
 * stored in the composer's normalized form (build-plan §2.2). The lesson is a
 * DRAFT (published_at null); the instructor finishes and publishes it.
 *
 * IMAGE RE-HOSTING — DEVIATION from the plan's "web images re-hosted through
 * Storage, never hot-linked": the fetch-url route is text/html-only, so remote
 * images can't ride the already-hardened fetch path cleanly (a separate,
 * separately-SSRF-guarded image fetcher would be net-new surface). v2 posture:
 * leave remote https image refs AS-IS in the draft — the instructor sees them
 * in the composer and can replace them via the existing MaterialUpload rail.
 * Known limitation: re-host <5MB images through Storage when a hardened image
 * fetch path exists; until then draft images may hot-link their source.
 */
export async function acceptLesson(input: {
  courseId: string;
  title: string;
  markdown: string;
  images?: { path: string; page?: number; alt?: string }[];
  copyrighted?: boolean;
}): Promise<{ error?: string; lessonId?: string; duplicate?: boolean }> {
  const parsed = acceptLessonSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  if (input.copyrighted) {
    return {
      error:
        "This source is marked copyrighted (questions only), so its text can't become a lesson. Generate questions or a worksheet from it instead.",
    };
  }
  for (const im of parsed.data.images ?? []) {
    if (!im.path.startsWith(`ingest/${parsed.data.courseId}/`)) {
      return { error: "Image path is not in this course's import folder" };
    }
  }

  // Round-trip through the block model: proves it loads and normalizes the
  // stored form. Never fed through rehype-raw; serialize emits markdown only.
  let contentMd: string;
  try {
    contentMd = serialize(parse(parsed.data.markdown));
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not read that content" };
  }

  const supabase = await createClient();
  // Reload-dup-accept guard: a live same-title lesson counts as accepted.
  const { data: dupe } = await supabase
    .from("lessons")
    .select("id")
    .eq("course_id", parsed.data.courseId)
    .eq("title", parsed.data.title.trim())
    .limit(1)
    .maybeSingle();
  if (dupe) return { lessonId: dupe.id, duplicate: true };

  const { data: last } = await supabase
    .from("lessons")
    .select("sort_order")
    .eq("course_id", parsed.data.courseId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("lessons")
    .insert({
      course_id: parsed.data.courseId,
      title: parsed.data.title.trim(),
      content_md: contentMd,
      published_at: null,
      sort_order: (last?.sort_order ?? 0) + 1,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };

  // Inline the selected photos: re-materialize each staged ingest image to the
  // lesson's materials prefix (students have NO ingest access — migration 012,
  // same reason acceptReading re-materializes files) and weave img blocks into
  // the content — after a matching "see page N" placeholder when there is one,
  // grouped after an hr otherwise.
  if ((parsed.data.images ?? []).length > 0) {
    const woven: WeaveImage[] = [];
    for (const im of parsed.data.images ?? []) {
      try {
        const bytes = await readIngestFile(parsed.data.courseId, im.path);
        const dest = materialPath(
          parsed.data.courseId,
          data.id,
          `${im.page ? `page-${im.page}-` : ""}${im.path.split("/").pop() ?? "image.png"}`
        );
        const { error: upErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(dest, bytes, { contentType: "image/png" });
        if (!upErr) woven.push({ path: dest, page: im.page, alt: im.alt });
      } catch {
        // A staged image that can't be read is skipped — photos are an
        // enhancement; the lesson still lands.
      }
    }
    if (woven.length > 0) {
      const withImages = serialize(weaveImages(parse(contentMd), woven));
      const { error: updErr } = await supabase
        .from("lessons")
        .update({ content_md: withImages })
        .eq("id", data.id);
      if (updErr) {
        return {
          lessonId: data.id,
          error: `The lesson was created, but inlining the photos failed: ${updErr.message}`,
        };
      }
    }
  }

  revalidatePath(`/courses/${parsed.data.courseId}/manage/lessons`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage`);
  return { lessonId: data.id };
}

// ── AI-assist surfaces (P3.6, SIMULATED via getProvider) ─────────────────────
// Two review-gated draft flows launched from a reading/quiz review card:
//  1. draftQuizlets → editable quizlet review → createQuizletLesson (a NEW draft
//     lesson whose content_md is the serialized :::quizlet block).
//  2. draftGradedQuestions → editable question review → acceptQuiz (the SAME
//     secure quiz path — quiz_questions/quiz_options/staff-only quiz_answers).
// Both return `simulated` so the UI badges the "Simulated AI" state; nothing is
// created until the instructor confirms in the review UI (locked decision 6).

/** Effective preset: explicit per-import pick, else the course's, else the tenant default, else the
 *  registry default. Unknown keys fall through (never trusted from the client). */
async function presetFor(courseId: string, pick?: string | null) {
  if (isPresetKey(pick)) return resolvePreset(pick);
  const supabase = await createClient();
  const [{ data: course }, { data: tenant }] = await Promise.all([
    supabase.from("courses").select("curriculum_preset").eq("id", courseId).maybeSingle(),
    supabase.from("tenants").select("default_curriculum_preset").limit(1).maybeSingle(),
  ]);
  return resolvePreset(course?.curriculum_preset, tenant?.default_curriculum_preset);
}

const draftQuizletsSchema = z.object({
  courseId: z.uuid(),
  text: z.string().min(1, "Nothing to draft from"),
  presetKey: z.string().max(40).nullish(),
});

/** Draft ungraded quizlets from a reading's text (SIMULATED). Returns the
 *  provider's Quizlet payloads for the review UI; creates nothing yet. */
export async function draftQuizlets(input: {
  courseId: string;
  text: string;
  presetKey?: string | null;
}): Promise<{ quizlets?: Quizlet[]; simulated?: boolean; error?: string }> {
  const parsed = draftQuizletsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const { provider, simulated } = getProvider();
  const preset = await presetFor(parsed.data.courseId, parsed.data.presetKey);
  try {
    const { quizlets } = await guarded(
      "quizlets",
      parsed.data.courseId,
      parsed.data.text.length,
      simulated,
      () => provider.generateQuizlets(parsed.data.text, preset)
    );
    return { quizlets, simulated };
  } catch (e) {
    return { error: budgetMessage(e) ?? (e instanceof Error ? e.message : "AI processing failed") };
  }
}

const draftGradedSchema = z.object({
  courseId: z.uuid(),
  text: z.string().min(1, "Nothing to draft from"),
  /** true = the source is quiz-shaped (extract questions); false = a reading
   *  (synthesize recognition questions from generated quizlets). */
  fromQuiz: z.boolean(),
  presetKey: z.string().max(40).nullish(),
});

/**
 * Draft GRADED questions (SIMULATED). Quiz-shaped sources go through
 * extractQuizFromText (question-shaped text); readings synthesize
 * multiple_choice questions from generateQuizlets' recognition shapes (every
 * row maps to a ≥2-option MC with a resolved correctIndex, so acceptQuiz's
 * canInclude filter keeps them). Returns rows for the review table; creates
 * nothing — the instructor confirms via acceptQuiz.
 */
export async function draftGradedQuestions(input: {
  courseId: string;
  text: string;
  fromQuiz: boolean;
  presetKey?: string | null;
}): Promise<{
  title?: string;
  questions?: ParsedQuestion[];
  simulated?: boolean;
  error?: string;
}> {
  const parsed = draftGradedSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const { provider, simulated } = getProvider();
  const preset = await presetFor(parsed.data.courseId, parsed.data.presetKey);
  try {
    const quiz = await guarded(
      parsed.data.fromQuiz ? "extract-quiz" : "graded-questions",
      parsed.data.courseId,
      parsed.data.text.length,
      simulated,
      () =>
        parsed.data.fromQuiz
          ? provider.extractQuizFromText(parsed.data.text)
          : provider.generateGradedQuestions(parsed.data.text, preset)
    );
    return { title: quiz.title, questions: quiz.questions, simulated };
  } catch (e) {
    return { error: budgetMessage(e) ?? (e instanceof Error ? e.message : "AI processing failed") };
  }
}

// ── worksheet / essay lane ──────────────────────────────────────────────────

const draftWorksheetSchema = z.object({
  courseId: z.uuid(),
  text: z.string().min(1, "Nothing to draft from").max(TEXT_CAP),
  presetKey: z.string().max(40).nullish(),
});

/**
 * Draft a worksheet (a preset-weighted mix of activities plus an instructor key) from a source.
 * The source text is never reprinted, which is what makes this lane safe for copyrighted books
 *. Creates nothing; the instructor confirms via acceptWorksheet.
 * `markdown` is what students see; `keyMd` is staff-only and is stored separately.
 */
export async function draftWorksheet(input: {
  courseId: string;
  text: string;
  presetKey?: string | null;
}): Promise<{
  worksheet?: Worksheet;
  markdown?: string;
  keyMd?: string;
  presetKey?: string;
  simulated?: boolean;
  error?: string;
}> {
  const parsed = draftWorksheetSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const { provider, simulated } = getProvider();
  const preset = await presetFor(parsed.data.courseId, parsed.data.presetKey);
  try {
    const worksheet = await guarded(
      "worksheet",
      parsed.data.courseId,
      parsed.data.text.length,
      simulated,
      () => provider.generateWorksheet(parsed.data.text, preset)
    );
    const { studentMd, keyMd } = renderWorksheet(worksheet, {
      leaderRead: preset.worksheet.leaderRead,
      essayWords: preset.worksheet.essayWords,
    });
    return { worksheet, markdown: studentMd, keyMd, presetKey: preset.key, simulated };
  } catch (e) {
    return { error: budgetMessage(e) ?? (e instanceof Error ? e.message : "AI processing failed") };
  }
}

const acceptWorksheetSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Worksheet needs a title").max(200),
  instructionsMd: z.string().trim().min(1, "Worksheet is empty").max(20_000),
  answerKeyMd: z.string().trim().max(40_000).optional(),
  presetKey: z.string().max(40).nullish(),
  pointsPossible: z.number().positive().max(1000).default(100),
  /** The structured draft, sent back from the client: re-validated below (client-supplied). */
  worksheet: z.object({ title: z.string().max(200), intro: z.string().max(4000), activities: z.array(z.unknown()).max(20) }).optional(),
});

/**
 * Save a reviewed worksheet as an ASSIGNMENT (text submission: students answer
 * in the submission box; assignments have no publish flag, so a worksheet is
 * visible to enrolled students as soon as it exists — the review gate in the
 * UI is the last stop). The instructor answer key goes to the staff-only
 * assignment_answer_keys table (migration 057), never into the assignment row.
 * Reload-dup guard: a live same-title assignment counts as already accepted.
 */
export async function acceptWorksheet(input: {
  courseId: string;
  title: string;
  instructionsMd: string;
  answerKeyMd?: string;
  presetKey?: string | null;
  pointsPossible?: number;
  worksheet?: Worksheet;
}): Promise<{ error?: string; assignmentId?: string; duplicate?: boolean }> {
  const parsed = acceptWorksheetSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("assignments")
    .select("id")
    .eq("course_id", parsed.data.courseId)
    .eq("title", parsed.data.title)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();
  if (existing) return { assignmentId: existing.id, duplicate: true };

  // Interactive form + machine key from the structured draft. The shuffle seed is the ORIGINAL
  // model title (worksheet.title), never the instructor-edited assignment title, so the form,
  // the key and the printable markdown all agree. Without a structured draft the assignment
  // stays a printable text worksheet.
  let built: ReturnType<typeof buildForm> | null = null;
  if (parsed.data.worksheet) {
    const { activities } = parseActivities(parsed.data.worksheet.activities);
    if (activities.length) {
      const preset = await presetFor(parsed.data.courseId, parsed.data.presetKey);
      built = buildForm(
        { title: parsed.data.worksheet.title, intro: parsed.data.worksheet.intro, activities },
        {
          seed: parsed.data.worksheet.title,
          leaderRead: preset.worksheet.leaderRead,
          essayWords: preset.worksheet.essayWords,
        }
      );
    }
  }

  const { data, error } = await supabase
    .from("assignments")
    .insert({
      course_id: parsed.data.courseId,
      title: parsed.data.title,
      instructions_md: parsed.data.instructionsMd,
      points_possible: parsed.data.pointsPossible,
      is_required_for_completion: false,
      worksheet_form: built ? (built.form as unknown as Json) : null,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };

  if (parsed.data.answerKeyMd || built) {
    const { error: keyError } = await supabase.from("assignment_answer_keys").insert({
      assignment_id: data.id,
      answer_key_md: parsed.data.answerKeyMd ?? "",
      key_json: built ? (built.key as unknown as Json) : null,
      preset_key: isPresetKey(parsed.data.presetKey) ? parsed.data.presetKey : null,
    });
    if (keyError) return { error: `Saved the worksheet but not its answer key: ${keyError.message}`, assignmentId: data.id };
  }

  revalidatePath(`/courses/${parsed.data.courseId}/manage/assignments`);
  revalidatePath(`/courses/${parsed.data.courseId}/assignments`);
  return { assignmentId: data.id };
}

const createQuizletLessonSchema = z.object({
  courseId: z.uuid(),
  sourceTitle: z.string().trim().min(1, "Needs a source title"),
  quizlets: z
    .array(
      z.object({
        prompt: z.string().trim().min(1),
        options: z.array(z.string().trim().min(1)).min(2),
        correct: z.number().int().nonnegative(),
        explain: z.string().optional(),
      })
    )
    .min(1, "No quizlets accepted"),
});

/**
 * Create a NEW draft lesson "Knowledge check: <title>" whose content_md is the
 * serialized :::quizlet block for the accepted quizlets (build-plan §2.2
 * serialization; ungraded per locked decision 4). Draft (published_at null) —
 * the instructor edits/publishes it. Chose NEW lesson over append-to-existing:
 * no lesson-picker data plumbing, deterministic, and the knowledge-check reads
 * as its own unit. Round-tripped through parse→serialize like acceptLesson so
 * the stored form is normalized and proven to load.
 */
export async function createQuizletLesson(input: {
  courseId: string;
  sourceTitle: string;
  quizlets: Quizlet[];
}): Promise<{ error?: string; lessonId?: string }> {
  const parsed = createQuizletLessonSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const block: Block = { type: "quizlet", questions: parsed.data.quizlets };
  let contentMd: string;
  try {
    contentMd = serialize(parse(serialize([block])));
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not build the lesson" };
  }

  const supabase = await createClient();
  const { data: last } = await supabase
    .from("lessons")
    .select("sort_order")
    .eq("course_id", parsed.data.courseId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("lessons")
    .insert({
      course_id: parsed.data.courseId,
      title: `Knowledge check: ${parsed.data.sourceTitle}`.slice(0, 200),
      content_md: contentMd,
      published_at: null,
      sort_order: (last?.sort_order ?? 0) + 1,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };

  revalidatePath(`/courses/${parsed.data.courseId}/manage/lessons`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage`);
  return { lessonId: data.id };
}

// NOTE: no `export type { DocumentKind }` re-export here — in a "use server"
// file Turbopack's server-actions loader turns that into a RUNTIME re-export
// ("ReferenceError: DocumentKind is not defined" at module evaluation, hit
// live 2026-07-19). Import the type from "@/lib/ai/provider" instead.
