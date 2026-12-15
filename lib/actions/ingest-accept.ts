"use server";

// Ingestion accept lanes: syllabus, quiz, reading and lesson.
// Each lands the exact artifact the instructor reviewed (see ingest.ts for the contract).

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TEXT_CAP } from "@/lib/ai/limits";
import { readIngestFile } from "@/lib/ingest/read-from-storage";
import { weaveImages, type WeaveImage } from "@/lib/ingest/weave-images";
import { STORAGE_BUCKET, materialPath, resourcePath, sanitizeFilename } from "@/lib/storage-paths";
import { parse } from "@/lib/editor/parse";
import { serialize } from "@/lib/editor/serialize";
import { addQuestionsBatch } from "@/lib/actions/quizzes";
import { canInclude, type ParsedQuestion } from "@/lib/quiz-paste-parser";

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
