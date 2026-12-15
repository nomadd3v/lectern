"use server";

// Ingestion AI-assist lanes: draft quizlets, graded questions and worksheets from a reviewed source.
// Each is review-gated: nothing is created until the instructor accepts in the review UI.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getProvider } from "@/lib/ai/provider";
import { TEXT_CAP } from "@/lib/ai/limits";
import { parseActivities, renderWorksheet, type Worksheet } from "@/lib/curriculum/worksheet";
import type { Json } from "@/lib/supabase/types";
import { buildForm } from "@/lib/curriculum/worksheet-form";
import { isPresetKey } from "@/lib/curriculum/presets";
import { parse } from "@/lib/editor/parse";
import { serialize } from "@/lib/editor/serialize";
import type { ParsedQuestion } from "@/lib/quiz-paste-parser";
import type { Block, Quizlet } from "@/lib/editor/blocks";
import { guarded, budgetMessage, presetFor } from "@/lib/actions/ingest-shared";

// ── AI-assist surfaces ─────────────────────
// Two review-gated draft flows launched from a reading/quiz review card:
//  1. draftQuizlets → editable quizlet review → createQuizletLesson (a NEW draft
//     lesson whose content_md is the serialized :::quizlet block).
//  2. draftGradedQuestions → editable question review → acceptQuiz (the SAME
//     secure quiz path — quiz_questions/quiz_options/staff-only quiz_answers).
// Both return `simulated` so the UI badges the "Simulated AI" state; nothing is
// created until the instructor confirms in the review UI (locked decision 6).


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
