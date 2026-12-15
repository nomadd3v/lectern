// Server actions: quizzes.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireApproved, requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/types";
import type { FormState } from "@/lib/actions/auth";

export type QuizAttempt =
  Database["lectern"]["Tables"]["quiz_attempts"]["Row"];

const quizSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Title is required"),
  description: z.string().trim(),
  attemptLimit: z.coerce.number().int().min(1, "At least 1 attempt"),
  requiredForCompletion: z.boolean(),
  shuffleChoices: z.boolean(),
});

export async function createQuiz(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = quizSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    description: formData.get("description") ?? "",
    attemptLimit: formData.get("attemptLimit") ?? 1,
    requiredForCompletion: formData.get("requiredForCompletion") === "1",
    shuffleChoices: true, // new quizzes shuffle by default; instructors can turn it off in settings
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  // Draft first (ADR-009): a quiz being built must not be student-visible;
  // the settings page's visibility toggle publishes it.
  const { data, error } = await supabase
    .from("quizzes")
    .insert({
      course_id: parsed.data.courseId,
      title: parsed.data.title,
      description: parsed.data.description,
      attempt_limit: parsed.data.attemptLimit,
      published_at: null,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };
  redirect(`/courses/${parsed.data.courseId}/manage/quizzes/${data.id}`);
}

const quizVisibilitySchema = z.object({
  courseId: z.uuid(),
  quizId: z.uuid(),
  visible: z.enum(["true", "false"]),
});

/** Draft ↔ published flip, mirroring setLessonVisibility (ADR-009). */
export async function setQuizVisibility(formData: FormData): Promise<void> {
  const parsed = quizVisibilitySchema.parse({
    courseId: formData.get("courseId"),
    quizId: formData.get("quizId"),
    visible: formData.get("visible"),
  });
  await requireCourseInstructor(parsed.courseId);
  const supabase = await createClient();
  const { error } = await supabase
    .from("quizzes")
    .update({
      published_at: parsed.visible === "true" ? new Date().toISOString() : null,
    })
    .eq("id", parsed.quizId)
    .eq("course_id", parsed.courseId);
  if (error) throw new Error(`Visibility change failed: ${error.message}`);
  revalidatePath(`/courses/${parsed.courseId}/quizzes`);
  revalidatePath(`/courses/${parsed.courseId}/manage/quizzes`);
  revalidatePath(`/courses/${parsed.courseId}/manage/quizzes/${parsed.quizId}`);
}

export async function updateQuiz(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const quizId = z.uuid().parse(formData.get("quizId"));
  const parsed = quizSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    description: formData.get("description") ?? "",
    attemptLimit: formData.get("attemptLimit") ?? 1,
    requiredForCompletion: formData.get("requiredForCompletion") === "1",
    shuffleChoices: formData.get("shuffleChoices") === "1",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase
    .from("quizzes")
    .update({
      title: parsed.data.title,
      description: parsed.data.description,
      attempt_limit: parsed.data.attemptLimit,
      is_required_for_completion: parsed.data.requiredForCompletion,
      shuffle_choices: parsed.data.shuffleChoices,
    })
    .eq("id", quizId)
    .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/quizzes`);
  return null;
}

/** Soft delete: hard deletion is console-only (ADR-002). */
export async function deleteQuiz(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const quizId = z.uuid().parse(formData.get("quizId"));
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "quiz",
    p_id: quizId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  redirect(`/courses/${courseId}/manage/quizzes`);
}

const questionSchema = z.object({
  courseId: z.uuid(),
  quizId: z.uuid(),
  prompt: z.string().trim().min(1, "Question prompt is required"),
  kind: z.enum(["multiple_choice", "true_false"]),
  options: z
    .array(z.string().trim().min(1))
    .min(2, "At least two answer options"),
  correctIndex: z.coerce.number().int().min(0),
});

/** Creates the question, its options, and the staff-only answer row. */
export async function addQuestion(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const kind = formData.get("kind") === "true_false"
    ? "true_false"
    : "multiple_choice";
  const rawOptions =
    kind === "true_false"
      ? ["True", "False"]
      : formData
          .getAll("options")
          .map((o) => String(o).trim())
          .filter(Boolean);

  const parsed = questionSchema.safeParse({
    courseId: formData.get("courseId"),
    quizId: formData.get("quizId"),
    prompt: formData.get("prompt"),
    kind,
    options: rawOptions,
    correctIndex: formData.get("correctIndex"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data.correctIndex >= parsed.data.options.length) {
    return { error: "Pick which option is correct" };
  }
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { data: last } = await supabase
    .from("quiz_questions")
    .select("sort_order")
    .eq("quiz_id", parsed.data.quizId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: question, error: qError } = await supabase
    .from("quiz_questions")
    .insert({
      quiz_id: parsed.data.quizId,
      prompt: parsed.data.prompt,
      kind: parsed.data.kind,
      sort_order: (last?.sort_order ?? 0) + 1,
    })
    .select("id")
    .single();
  if (qError) return { error: qError.message };

  const { data: options, error: oError } = await supabase
    .from("quiz_options")
    .insert(
      parsed.data.options.map((label, i) => ({
        question_id: question.id,
        label,
        sort_order: i,
      }))
    )
    .select("id, sort_order");
  if (oError) return { error: oError.message };

  const correct = (options ?? []).find(
    (o) => o.sort_order === parsed.data.correctIndex
  );
  if (!correct) return { error: "Failed to record correct answer" };
  const { error: aError } = await supabase.from("quiz_answers").insert({
    question_id: question.id,
    correct_option_id: correct.id,
  });
  if (aError) return { error: aError.message };

  revalidatePath(
    `/courses/${parsed.data.courseId}/manage/quizzes/${parsed.data.quizId}`
  );
  return null;
}

const updateQuestionSchema = z.object({
  courseId: z.uuid(),
  quizId: z.uuid(),
  questionId: z.uuid(),
  prompt: z.string().trim().min(1, "Question prompt is required"),
  options: z
    .array(
      z.object({
        id: z.uuid().optional(),
        label: z.string().trim().min(1, "Option text is required"),
      })
    )
    .min(2, "At least two answer options"),
  correctIndex: z.number().int().min(0, "Pick which option is correct"),
});

export type UpdateQuestionInput = {
  courseId: string;
  quizId: string;
  questionId: string;
  prompt: string;
  /** Final option set in display order. `id` present = keep/edit that row; absent = new option. */
  options: { id?: string; label: string }[];
  /** Index into `options` marking the correct choice. */
  correctIndex: number;
};

/**
 * Edits a question in place: prompt, options (add + remove), and the
 * answer key — all in one call.
 *
 * Removal is a true soft delete (migration 009): removed options go through
 * the `soft_delete` RPC, which enforces AT THE DATABASE that the current
 * correct answer is never deleted and that at least two live options
 * remain. Write order matters: kept options update and new options insert
 * first, then the answer key is re-pointed at the final set, and only then
 * are removed options soft-deleted — so the RPC's correct-answer guard
 * never fires against a row the final set still needs, and the live-sibling
 * count never dips below the final set's size (≥2 by validation).
 * The answer key is derived from `correctIndex`'s position in the final
 * set, not from a client-submitted option id — it is therefore structurally
 * impossible to point `quiz_answers` at an option the client didn't
 * (re)submit, or at a removed option.
 */
export async function updateQuestion(
  input: UpdateQuestionInput
): Promise<{ error?: string }> {
  const parsed = updateQuestionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data.correctIndex >= parsed.data.options.length) {
    return { error: "Pick which option is correct" };
  }
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();

  // Every submitted existing option id must belong to THIS question —
  // otherwise an instructor could "keep" (and thus relabel/point the
  // answer key at) a row from a different question.
  const { data: owned } = await supabase
    .from("quiz_options")
    .select("id")
    .eq("question_id", parsed.data.questionId);
  const ownedIds = new Set((owned ?? []).map((o) => o.id));

  const keptIds = parsed.data.options
    .map((o) => o.id)
    .filter((id): id is string => !!id);
  if (!keptIds.every((id) => ownedIds.has(id))) {
    return { error: "Options are out of sync — reload and try again" };
  }

  const removedIds = [...ownedIds].filter((id) => !keptIds.includes(id));

  const { error: qError } = await supabase
    .from("quiz_questions")
    .update({ prompt: parsed.data.prompt })
    .eq("id", parsed.data.questionId)
    .eq("quiz_id", parsed.data.quizId);
  if (qError) return { error: qError.message };

  // Resolve every final option to a real row id, in submitted order.
  const finalIds: string[] = new Array(parsed.data.options.length);
  const toInsert: { label: string; index: number }[] = [];

  for (let i = 0; i < parsed.data.options.length; i++) {
    const opt = parsed.data.options[i];
    if (opt.id) {
      const { error } = await supabase
        .from("quiz_options")
        .update({ label: opt.label, sort_order: i })
        .eq("id", opt.id);
      if (error) return { error: error.message };
      finalIds[i] = opt.id;
    } else {
      toInsert.push({ label: opt.label, index: i });
    }
  }

  if (toInsert.length > 0) {
    const { data: inserted, error } = await supabase
      .from("quiz_options")
      .insert(
        toInsert.map((o) => ({
          question_id: parsed.data.questionId,
          label: o.label,
          sort_order: o.index,
        }))
      )
      .select("id, sort_order");
    if (error) return { error: error.message };
    for (const row of inserted ?? []) {
      const match = toInsert.find((o) => o.index === row.sort_order);
      if (match) finalIds[match.index] = row.id;
    }
  }

  const correctOptionId = finalIds[parsed.data.correctIndex];
  if (!correctOptionId) return { error: "Failed to record correct answer" };

  const { error: aError } = await supabase
    .from("quiz_answers")
    .update({ correct_option_id: correctOptionId })
    .eq("question_id", parsed.data.questionId);
  if (aError) return { error: aError.message };

  // Answer key is final — now the removed options can go. The RPC re-checks
  // the invariants (never the correct answer; ≥2 live siblings remain).
  for (const removedId of removedIds) {
    const { error } = await supabase.rpc("soft_delete", {
      p_kind: "quiz_option",
      p_id: removedId,
    });
    if (error) return { error: error.message };
  }

  revalidatePath(
    `/courses/${parsed.data.courseId}/manage/quizzes/${parsed.data.quizId}`
  );
  return {};
}

const batchQuestionSchema = z.object({
  prompt: z.string().trim().min(1, "Question prompt is required"),
  kind: z.enum(["multiple_choice", "true_false"]),
  options: z
    .array(z.string().trim().min(1))
    .min(2, "At least two answer options"),
  correctIndex: z.number().int().min(0),
});

const addQuestionsBatchSchema = z.object({
  courseId: z.uuid(),
  quizId: z.uuid(),
  questions: z.array(batchQuestionSchema).min(1, "No questions to add"),
});

export type AddQuestionsBatchInput = {
  courseId: string;
  quizId: string;
  questions: {
    prompt: string;
    kind: "multiple_choice" | "true_false";
    options: string[];
    correctIndex: number;
  }[];
};

/**
 * Inserts multiple questions (each with options + a staff-only
 * quiz_answers row) in one call, with server-assigned contiguous
 * sort_order continuing from the quiz's current max. Used by the
 * paste-a-quiz importer and later by ingestion — same secure insert path
 * as `addQuestion`, just looped.
 */
export async function addQuestionsBatch(
  input: AddQuestionsBatchInput
): Promise<{ error?: string; inserted?: number }> {
  const parsed = addQuestionsBatchSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  for (const q of parsed.data.questions) {
    if (q.correctIndex >= q.options.length) {
      return {
        error: `"${q.prompt.slice(0, 40)}" is missing a correct answer`,
      };
    }
  }
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { data: last } = await supabase
    .from("quiz_questions")
    .select("sort_order")
    .eq("quiz_id", parsed.data.quizId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  let nextSort = (last?.sort_order ?? 0) + 1;

  let insertedCount = 0;
  for (const q of parsed.data.questions) {
    const { data: question, error: qError } = await supabase
      .from("quiz_questions")
      .insert({
        quiz_id: parsed.data.quizId,
        prompt: q.prompt,
        kind: q.kind,
        sort_order: nextSort++,
      })
      .select("id")
      .single();
    if (qError) return { error: qError.message };

    const { data: options, error: oError } = await supabase
      .from("quiz_options")
      .insert(
        q.options.map((label, i) => ({
          question_id: question.id,
          label,
          sort_order: i,
        }))
      )
      .select("id, sort_order");
    if (oError) return { error: oError.message };

    const correct = (options ?? []).find(
      (o) => o.sort_order === q.correctIndex
    );
    if (!correct) return { error: "Failed to record correct answer" };
    const { error: aError } = await supabase.from("quiz_answers").insert({
      question_id: question.id,
      correct_option_id: correct.id,
    });
    if (aError) return { error: aError.message };
    insertedCount++;
  }

  revalidatePath(
    `/courses/${parsed.data.courseId}/manage/quizzes/${parsed.data.quizId}`
  );
  return { inserted: insertedCount };
}

const duplicateQuestionSchema = z.object({
  courseId: z.uuid(),
  quizId: z.uuid(),
  questionId: z.uuid(),
});

/** Copies a question + its options + its answer row; sort_order = max+1. */
export async function duplicateQuestion(input: {
  courseId: string;
  quizId: string;
  questionId: string;
}): Promise<{ error?: string }> {
  const parsed = duplicateQuestionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { data: original } = await supabase
    .from("quiz_questions")
    .select("id, quiz_id, prompt, kind, quiz_options(id, label, sort_order)")
    .eq("id", parsed.data.questionId)
    .eq("quiz_id", parsed.data.quizId)
    .maybeSingle();
  if (!original) return { error: "Question not found" };

  const { data: answer } = await supabase
    .from("quiz_answers")
    .select("correct_option_id")
    .eq("question_id", original.id)
    .maybeSingle();

  const { data: last } = await supabase
    .from("quiz_questions")
    .select("sort_order")
    .eq("quiz_id", original.quiz_id)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: copy, error: qError } = await supabase
    .from("quiz_questions")
    .insert({
      quiz_id: original.quiz_id,
      prompt: `${original.prompt} (copy)`,
      kind: original.kind,
      sort_order: (last?.sort_order ?? 0) + 1,
    })
    .select("id")
    .single();
  if (qError) return { error: qError.message };

  const sortedOptions = [...original.quiz_options].sort(
    (a, b) => a.sort_order - b.sort_order
  );
  const { data: newOptions, error: oError } = await supabase
    .from("quiz_options")
    .insert(
      sortedOptions.map((o, i) => ({
        question_id: copy.id,
        label: o.label,
        sort_order: i,
      }))
    )
    .select("id, sort_order");
  if (oError) return { error: oError.message };

  const correctOriginalIndex = sortedOptions.findIndex(
    (o) => o.id === answer?.correct_option_id
  );
  const correct = (newOptions ?? []).find(
    (o) => o.sort_order === correctOriginalIndex
  );
  if (correct) {
    const { error: aError } = await supabase.from("quiz_answers").insert({
      question_id: copy.id,
      correct_option_id: correct.id,
    });
    if (aError) return { error: aError.message };
  }

  revalidatePath(
    `/courses/${parsed.data.courseId}/manage/quizzes/${original.quiz_id}`
  );
  return {};
}

const reorderQuestionsSchema = z.object({
  courseId: z.uuid(),
  quizId: z.uuid(),
  orderedIds: z.array(z.uuid()).min(1),
});

/**
 * Batch reorder: validates the submitted id list is exactly the quiz's
 * current set of (non-deleted) questions — same set-equality pattern as
 * the lesson reorder action — then writes sort_order = array index.
 */
export async function reorderQuestions(input: {
  courseId: string;
  quizId: string;
  orderedIds: string[];
}): Promise<{ error?: string }> {
  const parsed = reorderQuestionsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  // quiz_questions_select already filters deleted_at is null, so this is
  // the current LIVE set for the quiz.
  const { data: existing } = await supabase
    .from("quiz_questions")
    .select("id")
    .eq("quiz_id", parsed.data.quizId);
  const existingIds = new Set((existing ?? []).map((q) => q.id));
  const submittedIds = new Set(parsed.data.orderedIds);
  if (
    existingIds.size !== submittedIds.size ||
    parsed.data.orderedIds.length !== submittedIds.size ||
    ![...existingIds].every((id) => submittedIds.has(id))
  ) {
    return { error: "Questions are out of sync — reload and try again" };
  }

  for (let i = 0; i < parsed.data.orderedIds.length; i++) {
    const { error } = await supabase
      .from("quiz_questions")
      .update({ sort_order: i })
      .eq("id", parsed.data.orderedIds[i])
      .eq("quiz_id", parsed.data.quizId);
    if (error) return { error: error.message };
  }

  revalidatePath(
    `/courses/${parsed.data.courseId}/manage/quizzes/${parsed.data.quizId}`
  );
  return {};
}

/** Soft delete: hard deletion is console-only (ADR-002). */
export async function deleteQuestion(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const questionId = z.uuid().parse(formData.get("questionId"));
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "quiz_question",
    p_id: questionId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidatePath(`/courses/${courseId}/manage/quizzes`);
}

const attemptSchema = z.object({
  courseId: z.uuid(),
  quizId: z.uuid(),
  answers: z.record(z.uuid(), z.uuid()),
});

/**
 * Wraps the security-definer RPC — scoring happens in the database where the
 * answer key lives; the client never sees correct options.
 */
export async function submitQuizAttempt(input: {
  courseId: string;
  quizId: string;
  answers: Record<string, string>;
}): Promise<{ attempt?: QuizAttempt; error?: string }> {
  const parsed = attemptSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireApproved();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_quiz_attempt", {
    p_quiz_id: parsed.data.quizId,
    p_answers: parsed.data.answers,
  });
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/quizzes/${parsed.data.quizId}`);
  return { attempt: data as QuizAttempt };
}
