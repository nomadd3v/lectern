// Server actions: courses.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPresetKey } from "@/lib/curriculum/presets";
import { requireAdmin, requireCourseInstructor, requireStaff } from "@/lib/auth";
import { completionStatuses } from "@/lib/gradebook";
import { createClient } from "@/lib/supabase/server";
import { addDays, isIsoDate, todayEastern } from "@/lib/pacing";
import type { FormState } from "@/lib/actions/auth";

const courseSchema = z.object({
  title: z.string().trim().min(2, "Title is required"),
  description: z.string().trim().max(2000),
});

export async function createCourse(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const profile = await requireStaff();
  const parsed = courseSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("courses")
    .insert({ ...parsed.data, instructor_id: profile.id })
    .select("id")
    .single();
  if (error) return { error: error.message };
  redirect(`/courses/${data.id}/manage`);
}

/** Bare YYYY-MM-DD from <input type="date">, or "" to clear. */
const dateField = z
  .string()
  .trim()
  .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date.");

export async function updateCourse(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const { profile } = await requireCourseInstructor(courseId);
  const parsed = courseSchema
    .extend({
      status: z.enum(["draft", "published", "archived"]),
      cohortId: z.uuid().or(z.literal("")),
      instructorId: z.uuid().or(z.literal("")),
      // Admin-only money field. `feeField` marks that the form carried it, so
      // an instructor's save (no field) never touches the fee.
      feeField: z.string().optional(),
      chargeFee: z.string().optional(),
      passThresholdPct: z.coerce
        .number()
        .min(0, "Pass threshold must be between 0 and 100")
        .max(100, "Pass threshold must be between 0 and 100"),
      // Course dates (migration 037). Absent key = leave untouched.
      startsOn: dateField.optional(),
      endsOn: dateField.optional(),
      // Who teaches on the recorded videos, when not the instructor (migration 053). "" clears.
      lecturerName: z.string().trim().max(120, "Lecturer name is too long").optional(),
      // Curriculum preset (migration 057). Admin-only; absent key = leave untouched, "" clears.
      curriculumPreset: z
        .string()
        .refine((v) => v === "" || isPresetKey(v), "Unknown curriculum preset")
        .optional(),
    })
    .safeParse({
      title: formData.get("title"),
      description: formData.get("description") ?? "",
      status: formData.get("status"),
      cohortId: formData.get("cohortId") ?? "",
      instructorId: formData.get("instructorId") ?? "",
      feeField: formData.get("feeField") ?? undefined,
      chargeFee: formData.get("chargeFee") ?? undefined,
      passThresholdPct: formData.get("passThresholdPct") ?? 70,
      startsOn: formData.get("startsOn") ?? undefined,
      endsOn: formData.get("endsOn") ?? undefined,
      lecturerName: formData.get("lecturerName") ?? undefined,
      curriculumPreset: formData.get("curriculumPreset") ?? undefined,
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { startsOn, endsOn } = parsed.data;
  if (startsOn && endsOn && endsOn < startsOn) {
    return { error: "The end date can't be before the start date." };
  }
  const dateUpdate: { starts_on?: string | null; ends_on?: string | null } = {};
  if (startsOn !== undefined) dateUpdate.starts_on = startsOn || null;
  if (endsOn !== undefined) dateUpdate.ends_on = endsOn || null;

  // billing_enabled: whether students are billed online for this course (prices come from the
  // price sheet in lib/pricing.ts by tier and plan). Admin only; unchecked = off.
  let feeUpdate: { billing_enabled?: boolean } = {};
  if (profile.role === "admin" && parsed.data.feeField) {
    feeUpdate = { billing_enabled: Boolean(parsed.data.chargeFee) };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("courses")
    .update({
      title: parsed.data.title,
      description: parsed.data.description,
      status: parsed.data.status,
      cohort_id: parsed.data.cohortId || null,
      pass_threshold_pct: parsed.data.passThresholdPct,
      ...feeUpdate,
      ...dateUpdate,
      ...(profile.role === "admin" && parsed.data.curriculumPreset !== undefined
        ? { curriculum_preset: parsed.data.curriculumPreset || null }
        : {}),
      ...(parsed.data.lecturerName !== undefined
        ? { lecturer_name: parsed.data.lecturerName || null }
        : {}),
      // Reassigning a course is admin-only; instructors can't hand off.
      ...(profile.role === "admin" && parsed.data.instructorId
        ? { instructor_id: parsed.data.instructorId }
        : {}),
    })
    .eq("id", courseId);
  if (error) return { error: error.message };
  revalidatePath(`/courses/${courseId}`);
  revalidatePath("/billing");
  return null;
}

const publishSchema = z.object({ courseId: z.uuid() });

/**
 * Convenience wrapper around updateCourse's status write, used by the Go-Live
 * dialog (components/publish-course.tsx). Every preflight item (no lessons,
 * empty quizzes, nobody enrolled) is advisory and computed by the caller —
 * this action enforces nothing beyond the instructor gate.
 *
 * Zero lessons USED to be a hard block. It isn't any more:
 * classes meet live online (recorded) and lesson pages may not exist yet, so a
 * published course whose only content is a syllabus in Resources is the normal
 * case, not a mistake. The block was app-layer only anyway — the status
 * <select> on the settings page always let it through.
 */
export async function publishCourse(input: {
  courseId: string;
}): Promise<{ error?: string }> {
  const parsed = publishSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase
    .from("courses")
    .update({ status: "published" })
    .eq("id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage`);
  return {};
}

/**
 * Soft delete (admin-only; the protect_course_deleted_at trigger and RLS
 * enforce it, this gate is UX). The course and its entire subtree disappear
 * for every role; restore and hard deletion are console-only (ADR-002).
 */
export async function deleteCourse(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  await requireAdmin();
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "course",
    p_id: courseId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  redirect("/courses");
}

const enrollSchema = z.object({
  courseId: z.uuid(),
  studentId: z.uuid(),
});

export async function enrollStudent(formData: FormData): Promise<void> {
  const { courseId, studentId } = enrollSchema.parse({
    courseId: formData.get("courseId"),
    studentId: formData.get("studentId"),
  });
  const { profile } = await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.from("enrollments").upsert(
    {
      course_id: courseId,
      student_id: studentId,
      status: "active",
      enrolled_by: profile.id,
    },
    { onConflict: "course_id,student_id" }
  );
  if (error) throw new Error(`Enroll failed: ${error.message}`);
  revalidatePath(`/courses/${courseId}/manage/roster`);
}

const completionSchema = z.object({
  courseId: z.uuid(),
  studentId: z.uuid(),
  completed: z.enum(["true", "false"]),
  overrideReason: z.string().trim().optional(),
});

/**
 * Marks/unmarks a student's course completion. Stamps completed_at ONLY
 * (ADR-005): enrollment status stays active so the student keeps course
 * access and roster/gradebook visibility. Transcripts and certificates key
 * on completed_at.
 *
 * Pass gate: stamping is refused unless the student passes (course grade >= the
 * course's pass_threshold_pct AND every required-for-completion item submitted)
 * or the instructor supplies a written override reason (min 10 chars), which is
 * stored with who gave it. Undo clears the stamp and any stored override.
 */
export async function setCourseCompletion(formData: FormData): Promise<void> {
  const { courseId, studentId, completed, overrideReason } =
    completionSchema.parse({
      courseId: formData.get("courseId"),
      studentId: formData.get("studentId"),
      completed: formData.get("completed"),
      overrideReason: formData.get("overrideReason") ?? undefined,
    });
  const { profile, course } = await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const completing = completed === "true";

  let override: { reason: string; by: string } | null = null;
  if (completing) {
    const status = (
      await completionStatuses(courseId, Number(course.pass_threshold_pct), [
        studentId,
      ])
    ).get(studentId);
    if (!status?.passing) {
      const reason = z
        .string()
        .min(
          10,
          "Give a written reason of at least 10 characters to complete below the pass bar"
        )
        .parse(overrideReason ?? "");
      override = { reason, by: profile.id };
    }
  }

  let query = supabase
    .from("enrollments")
    .update({
      completed_at: completing ? new Date().toISOString() : null,
      completion_override_reason: override?.reason ?? null,
      completion_override_by: override?.by ?? null,
    })
    .eq("course_id", courseId)
    .eq("student_id", studentId);
  // Completion is only stampable on an active enrollment; undo works
  // regardless so a stamp on a since-dropped student can still be cleared.
  if (completing) query = query.eq("status", "active");
  const { data, error } = await query.select("id");
  if (error) throw new Error(`Completion update failed: ${error.message}`);
  if (!data?.length) {
    throw new Error("No active enrollment found for this student");
  }
  revalidatePath(`/courses/${courseId}/manage/roster`);
  revalidatePath("/transcripts");
  revalidatePath("/certificates");
}

export async function dropStudent(formData: FormData): Promise<void> {
  const { courseId, studentId } = enrollSchema.parse({
    courseId: formData.get("courseId"),
    studentId: formData.get("studentId"),
  });
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase
    .from("enrollments")
    .update({ status: "dropped" })
    .eq("course_id", courseId)
    .eq("student_id", studentId);
  if (error) throw new Error(`Drop failed: ${error.message}`);
  revalidatePath(`/courses/${courseId}/manage/roster`);
}

// Rolling starts (ADR-021). Any calendar date (past allowed so a student who
// really began earlier can be backdated; at most ~1 year ahead), or empty to
// clear pacing. Empty pace means standard.
const pacingSchema = z.object({
  courseId: z.uuid(),
  studentId: z.uuid(),
  startOn: z
    .string()
    .trim()
    .refine((v) => v === "" || isIsoDate(v), "Enter a valid start date")
    .refine(
      (v) => v === "" || (v >= "2020-01-01" && v <= addDays(todayEastern(), 366)),
      "Start date must be within the next year"
    ),
  pace: z.enum(["standard", "intensive", ""]),
});

/**
 * Sets (or clears) a student's start date and pace on their enrollment.
 * Clearing the start date removes pacing: everything published is visible again.
 */
export async function setEnrollmentPacing(formData: FormData): Promise<void> {
  const parsed = pacingSchema.safeParse({
    courseId: formData.get("courseId"),
    studentId: formData.get("studentId"),
    startOn: formData.get("startOn") ?? "",
    pace: formData.get("pace") ?? "",
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  const { courseId, studentId, startOn, pace } = parsed.data;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("enrollments")
    .update({
      start_on: startOn || null,
      pace: startOn ? pace || null : null,
    })
    .eq("course_id", courseId)
    .eq("student_id", studentId)
    .select("id");
  if (error) throw new Error(`Pacing update failed: ${error.message}`);
  if (!data?.length) throw new Error("No enrollment found for this student");
  revalidatePath(`/courses/${courseId}/manage/roster`);
  revalidatePath(`/courses/${courseId}`);
  revalidatePath("/dashboard");
}
