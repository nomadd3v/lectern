// Server actions: assignments.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireApproved, requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

const assignmentSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Title is required"),
  instructionsMd: z.string(),
  dueAt: z.string(),
  pointsPossible: z.coerce.number().positive("Points must be positive"),
  requiredForCompletion: z.boolean(),
});

export async function createAssignment(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = assignmentSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    instructionsMd: formData.get("instructionsMd") ?? "",
    dueAt: formData.get("dueAt") ?? "",
    pointsPossible: formData.get("pointsPossible") ?? 100,
    requiredForCompletion: formData.get("requiredForCompletion") === "1",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase.from("assignments").insert({
    course_id: parsed.data.courseId,
    title: parsed.data.title,
    instructions_md: parsed.data.instructionsMd,
    due_at: parsed.data.dueAt ? new Date(parsed.data.dueAt).toISOString() : null,
    points_possible: parsed.data.pointsPossible,
    is_required_for_completion: parsed.data.requiredForCompletion,
  });
  if (error) return { error: error.message };
  redirect(`/courses/${parsed.data.courseId}/manage/assignments`);
}

export async function updateAssignment(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const assignmentId = z.uuid().parse(formData.get("assignmentId"));
  const parsed = assignmentSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    instructionsMd: formData.get("instructionsMd") ?? "",
    dueAt: formData.get("dueAt") ?? "",
    pointsPossible: formData.get("pointsPossible") ?? 100,
    requiredForCompletion: formData.get("requiredForCompletion") === "1",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase
    .from("assignments")
    .update({
      title: parsed.data.title,
      instructions_md: parsed.data.instructionsMd,
      due_at: parsed.data.dueAt
        ? new Date(parsed.data.dueAt).toISOString()
        : null,
      points_possible: parsed.data.pointsPossible,
      is_required_for_completion: parsed.data.requiredForCompletion,
    })
    .eq("id", assignmentId)
    .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/assignments`);
  return null;
}

/** Soft delete: hard deletion is console-only (ADR-002). */
export async function deleteAssignment(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const assignmentId = z.uuid().parse(formData.get("assignmentId"));
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "assignment",
    p_id: assignmentId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  redirect(`/courses/${courseId}/manage/assignments`);
}

const submitSchema = z.object({
  courseId: z.uuid(),
  assignmentId: z.uuid(),
  bodyText: z.string().trim(),
  filePath: z.string(),
});

/**
 * Student submission (file already uploaded browser→Storage when present).
 * RLS enforces: own row, enrolled, not yet graded.
 */
export async function submitAssignment(input: {
  courseId: string;
  assignmentId: string;
  bodyText: string;
  filePath: string;
}): Promise<{ error?: string }> {
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const profile = await requireApproved();
  if (
    parsed.data.filePath &&
    !parsed.data.filePath.startsWith(
      `submissions/${parsed.data.courseId}/${parsed.data.assignmentId}/${profile.id}/`
    )
  ) {
    return { error: "File path does not match this assignment" };
  }

  const supabase = await createClient();
  // The form only sends filePath when a NEW file was picked — a text-only
  // revision must keep the previously attached file.
  const { data: existing } = await supabase
    .from("submissions")
    .select("file_path")
    .eq("assignment_id", parsed.data.assignmentId)
    .eq("student_id", profile.id)
    .maybeSingle();
  const filePath = parsed.data.filePath || existing?.file_path || null;
  if (!parsed.data.bodyText && !filePath) {
    return { error: "Add some text or attach a file before submitting" };
  }
  const { error } = await supabase.from("submissions").upsert(
    {
      assignment_id: parsed.data.assignmentId,
      student_id: profile.id,
      body_text: parsed.data.bodyText || null,
      file_path: filePath,
      submitted_at: new Date().toISOString(),
    },
    { onConflict: "assignment_id,student_id" }
  );
  if (error) {
    return {
      error: error.message.includes("row-level security")
        ? "This submission is already graded and can no longer be changed."
        : error.message,
    };
  }
  revalidatePath(
    `/courses/${parsed.data.courseId}/assignments/${parsed.data.assignmentId}`
  );
  return {};
}

const gradeSchema = z.object({
  courseId: z.uuid(),
  submissionId: z.uuid(),
  score: z.coerce.number().min(0, "Score must be ≥ 0"),
  feedback: z.string().trim(),
});

export async function gradeSubmission(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = gradeSchema.safeParse({
    courseId: formData.get("courseId"),
    submissionId: formData.get("submissionId"),
    score: formData.get("score"),
    feedback: formData.get("feedback") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { profile } = await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  // courseId and submissionId are two INDEPENDENT form fields, and the gate
  // above only checks the first. Nothing tied them together: an instructor of
  // course A could post submissionId from course B and grade it. So resolve the
  // submission's real course through its assignment and require the match — the
  // gate then means what it reads as.
  const { data: target } = await supabase
    .from("submissions")
    .select("id, assignments(course_id, points_possible)")
    .eq("id", parsed.data.submissionId)
    .maybeSingle();
  if (!target || target.assignments?.course_id !== parsed.data.courseId) {
    return { error: "That submission isn’t part of this course." };
  }
  // The browser max attribute is advisory only — cap server-side so a typo
  // (250 for 25) can't flow a >100% grade into every average.
  const max = target.assignments?.points_possible;
  if (max != null && parsed.data.score > max) {
    return { error: `Score cannot exceed ${max} points` };
  }
  const { error } = await supabase
    .from("submissions")
    .update({
      score: parsed.data.score,
      feedback: parsed.data.feedback || null,
      graded_by: profile.id,
      graded_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.submissionId);
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/manage`);
  revalidatePath(`/courses/${parsed.data.courseId}/grades`);
  revalidatePath("/grades");
  revalidatePath("/transcripts");
  return null;
}
