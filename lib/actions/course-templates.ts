// Server actions: course templates.
"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireCourseInstructor, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

const weeklySchema = z.object({
  title: z.string().trim().min(2, "Title is required"),
  description: z.string().trim().max(2000),
  weeks: z.coerce.number().int().min(1).max(52),
});

/**
 * "Weekly course" template: creates the course plus N stub lessons titled
 * "Week 1"…"Week N" so a teacher never starts from a blank page. Loops the
 * same insert createLesson does — sort_order is server-assigned either way.
 */
export async function createCourseFromTemplate(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const profile = await requireStaff();
  const parsed = weeklySchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? "",
    weeks: formData.get("weeks") ?? 16,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { data: course, error: courseError } = await supabase
    .from("courses")
    .insert({
      title: parsed.data.title,
      description: parsed.data.description,
      instructor_id: profile.id,
    })
    .select("id")
    .single();
  if (courseError) return { error: courseError.message };

  // Seeded shells start as drafts (QA 2026-07-19: the column default made
  // every untouched "Week n" visible — an empty lesson exposed at go-live).
  const lessonRows = Array.from({ length: parsed.data.weeks }, (_, i) => ({
    course_id: course.id,
    title: `Week ${i + 1}`,
    sort_order: i + 1,
    published_at: null,
  }));
  const { error: lessonsError } = await supabase.from("lessons").insert(lessonRows);
  if (lessonsError) return { error: lessonsError.message };

  redirect(`/courses/${course.id}/manage`);
}

const copySchema = z.object({ sourceCourseId: z.uuid("Choose a course to copy") });

/**
 * "Copy an existing course" template: duplicates lessons, lesson
 * attachments, assignments, and quizzes (questions/options/answer key) into
 * a brand-new draft course. Enrollments, submissions, quiz attempts, and
 * completions are never copied (ADR-002/soft-delete posture also means
 * copied attachment/resource rows SHARE the source's storage_path — app
 * code never deletes storage objects, so this is safe). Runs as a plain
 * sequential insert loop (not batched) so option/question id remaps stay
 * simple and correct — course sizes here are small.
 */
export async function copyCourse(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = copySchema.safeParse({
    sourceCourseId: formData.get("sourceCourseId"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { course: sourceCourse } = await requireCourseInstructor(
    parsed.data.sourceCourseId
  );
  const supabase = await createClient();

  const { data: newCourse, error: courseError } = await supabase
    .from("courses")
    .insert({
      title: `Copy of ${sourceCourse.title}`,
      description: sourceCourse.description,
      instructor_id: sourceCourse.instructor_id,
      status: "draft",
    })
    .select("id")
    .single();
  if (courseError) return { error: courseError.message };
  const newCourseId: string = newCourse.id;

  // Lessons (mapped old id -> new id for attachments below).
  const { data: sourceLessons } = await supabase
    .from("lessons")
    .select("id, title, section_title, content_md, sort_order, published_at")
    .eq("course_id", parsed.data.sourceCourseId)
    .order("sort_order");
  const lessonIdMap = new Map<string, string>();
  for (const lesson of sourceLessons ?? []) {
    // Carry draft state over — omitting published_at would let the column
    // default silently publish every draft in the copy.
    const { data: newLesson, error: lessonError } = await supabase
      .from("lessons")
      .insert({
        course_id: newCourseId,
        title: lesson.title,
        section_title: lesson.section_title,
        content_md: lesson.content_md,
        sort_order: lesson.sort_order,
        published_at: lesson.published_at,
      })
      .select("id")
      .single();
    if (lessonError) return { error: lessonError.message };
    lessonIdMap.set(lesson.id, newLesson.id);
  }

  // Lesson attachments — share storage_path (no storage object is copied).
  if (lessonIdMap.size > 0) {
    const { data: attachments } = await supabase
      .from("lesson_attachments")
      .select("lesson_id, kind, title, url, storage_path, mime_type, size_bytes")
      .in("lesson_id", Array.from(lessonIdMap.keys()));
    if (attachments?.length) {
      const rows = attachments.map((a) => ({
        lesson_id: lessonIdMap.get(a.lesson_id)!,
        kind: a.kind,
        title: a.title,
        url: a.url,
        storage_path: a.storage_path,
        mime_type: a.mime_type,
        size_bytes: a.size_bytes,
      }));
      const { error: attachError } = await supabase.from("lesson_attachments").insert(rows);
      if (attachError) return { error: attachError.message };
    }
  }

  // Assignments — due dates don't carry into a new term.
  const { data: assignments } = await supabase
    .from("assignments")
    .select("title, instructions_md, points_possible")
    .eq("course_id", parsed.data.sourceCourseId);
  if (assignments?.length) {
    const rows = assignments.map((a) => ({
      course_id: newCourseId,
      title: a.title,
      instructions_md: a.instructions_md,
      points_possible: a.points_possible,
    }));
    const { error: assignError } = await supabase.from("assignments").insert(rows);
    if (assignError) return { error: assignError.message };
  }

  // Quizzes -> questions -> options -> staff-only answer key, remapped.
  const { data: quizzes } = await supabase
    .from("quizzes")
    .select("id, title, description, attempt_limit, published_at")
    .eq("course_id", parsed.data.sourceCourseId);
  for (const quiz of quizzes ?? []) {
    // Carry draft state over (ADR-009) — omitting published_at would let the
    // column default silently publish every draft quiz in the copy.
    const { data: newQuiz, error: quizError } = await supabase
      .from("quizzes")
      .insert({
        course_id: newCourseId,
        title: quiz.title,
        description: quiz.description,
        attempt_limit: quiz.attempt_limit,
        published_at: quiz.published_at,
      })
      .select("id")
      .single();
    if (quizError) return { error: quizError.message };

    const { data: questions } = await supabase
      .from("quiz_questions")
      .select("id, prompt, kind, sort_order")
      .eq("quiz_id", quiz.id)
      .order("sort_order");
    for (const question of questions ?? []) {
      const { data: newQuestion, error: questionError } = await supabase
        .from("quiz_questions")
        .insert({
          quiz_id: newQuiz.id,
          prompt: question.prompt,
          kind: question.kind,
          sort_order: question.sort_order,
        })
        .select("id")
        .single();
      if (questionError) return { error: questionError.message };

      const { data: options } = await supabase
        .from("quiz_options")
        .select("id, label, sort_order")
        .eq("question_id", question.id)
        .order("sort_order");
      const optionIdMap = new Map<string, string>();
      for (const option of options ?? []) {
        const { data: newOption, error: optionError } = await supabase
          .from("quiz_options")
          .insert({
            question_id: newQuestion.id,
            label: option.label,
            sort_order: option.sort_order,
          })
          .select("id")
          .single();
        if (optionError) return { error: optionError.message };
        optionIdMap.set(option.id, newOption.id);
      }

      // Remap the answer key onto the NEW option id — never copy
      // correct_option_id verbatim, it would point at the source course's
      // option row (broken key / cross-course leak).
      const { data: answer } = await supabase
        .from("quiz_answers")
        .select("correct_option_id")
        .eq("question_id", question.id)
        .maybeSingle();
      if (answer) {
        const newCorrectOptionId = optionIdMap.get(answer.correct_option_id);
        if (newCorrectOptionId) {
          const { error: answerError } = await supabase.from("quiz_answers").insert({
            question_id: newQuestion.id,
            correct_option_id: newCorrectOptionId,
          });
          if (answerError) return { error: answerError.message };
        }
      }
    }
  }

  // Course resources — also share storage_path.
  const { data: resources } = await supabase
    .from("course_resources")
    .select("kind, title, author, url, storage_path, mime_type, size_bytes, sort_order")
    .eq("course_id", parsed.data.sourceCourseId);
  if (resources?.length) {
    const rows = resources.map((r) => ({ course_id: newCourseId, ...r }));
    const { error: resourceError } = await supabase.from("course_resources").insert(rows);
    if (resourceError) return { error: resourceError.message };
  }

  redirect(`/courses/${newCourseId}/manage`);
}
