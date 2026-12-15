"use server";

// Weighted grade categories + manual grade items (ADR-017).
// Every export follows the repo mutation contract: gate via lib/auth.ts, zod
// safeParse, supabase call, FormState back. Deletes are soft, via the
// soft_delete RPC's `grade_category` / `manual_grade_item` branches — never a
// .delete() (ADR-002). Manual grades are never deleted at all: clearing a
// score writes null.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

function revalidateCourseGrades(courseId: string): void {
  revalidatePath(`/courses/${courseId}/manage/categories`);
  revalidatePath(`/courses/${courseId}/manage/gradebook`);
  revalidatePath(`/courses/${courseId}/grades`);
  revalidatePath("/grades");
  revalidatePath("/transcripts");
}

// ── Categories ──────────────────────────────────────────────────────────────

const categorySchema = z.object({
  courseId: z.uuid(),
  name: z.string().trim().min(1, "Name is required"),
  weight: z.coerce
    .number()
    .min(0, "Weight cannot be negative")
    .max(100, "Weight cannot exceed 100%"),
  sortOrder: z.coerce.number().int(),
});

export async function createGradeCategory(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = categorySchema.safeParse({
    courseId: formData.get("courseId"),
    name: formData.get("name"),
    weight: formData.get("weight") ?? 0,
    sortOrder: formData.get("sortOrder") ?? 0,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase.from("grade_categories").insert({
    course_id: parsed.data.courseId,
    name: parsed.data.name,
    weight: parsed.data.weight,
    sort_order: parsed.data.sortOrder,
  });
  if (error) return { error: error.message };
  revalidateCourseGrades(parsed.data.courseId);
  return null;
}

export async function updateGradeCategory(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const categoryId = z.uuid().parse(formData.get("categoryId"));
  const parsed = categorySchema.safeParse({
    courseId: formData.get("courseId"),
    name: formData.get("name"),
    weight: formData.get("weight") ?? 0,
    sortOrder: formData.get("sortOrder") ?? 0,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase
    .from("grade_categories")
    .update({
      name: parsed.data.name,
      weight: parsed.data.weight,
      sort_order: parsed.data.sortOrder,
    })
    .eq("id", categoryId)
    .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidateCourseGrades(parsed.data.courseId);
  return null;
}

/** Soft delete. Member items keep their scores and become uncategorized. */
export async function deleteGradeCategory(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const categoryId = z.uuid().parse(formData.get("categoryId"));
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "grade_category",
    p_id: categoryId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidateCourseGrades(courseId);
}

// ── Item → category assignment ──────────────────────────────────────────────

const assignCategorySchema = z.object({
  courseId: z.uuid(),
  itemKind: z.enum(["assignment", "quiz", "manual"]),
  itemId: z.uuid(),
  /** "" clears the category (item stops counting toward the weighted grade). */
  categoryId: z.union([z.uuid(), z.literal("")]),
});

export async function setItemCategory(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = assignCategorySchema.safeParse({
    courseId: formData.get("courseId"),
    itemKind: formData.get("itemKind"),
    itemId: formData.get("itemId"),
    categoryId: formData.get("categoryId") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const table =
    parsed.data.itemKind === "assignment"
      ? "assignments"
      : parsed.data.itemKind === "quiz"
        ? "quizzes"
        : "manual_grade_items";
  const categoryId = parsed.data.categoryId || null;

  // Cross-course guard: the .eq("course_id") makes a forged itemId from
  // another course a no-op even for an admin, who passes the gate everywhere.
  const { error } =
    table === "assignments"
      ? await supabase
          .from("assignments")
          .update({ category_id: categoryId })
          .eq("id", parsed.data.itemId)
          .eq("course_id", parsed.data.courseId)
      : table === "quizzes"
        ? await supabase
            .from("quizzes")
            .update({ category_id: categoryId })
            .eq("id", parsed.data.itemId)
            .eq("course_id", parsed.data.courseId)
        : await supabase
            .from("manual_grade_items")
            .update({ category_id: categoryId })
            .eq("id", parsed.data.itemId)
            .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidateCourseGrades(parsed.data.courseId);
  return null;
}

// ── Manual grade items (Participation & friends) ────────────────────────────

const manualItemSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Title is required"),
  pointsPossible: z.coerce.number().positive("Points must be positive"),
  categoryId: z.union([z.uuid(), z.literal("")]),
  sortOrder: z.coerce.number().int(),
});

export async function createManualItem(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = manualItemSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    pointsPossible: formData.get("pointsPossible") ?? 100,
    categoryId: formData.get("categoryId") ?? "",
    sortOrder: formData.get("sortOrder") ?? 0,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase.from("manual_grade_items").insert({
    course_id: parsed.data.courseId,
    title: parsed.data.title,
    points_possible: parsed.data.pointsPossible,
    category_id: parsed.data.categoryId || null,
    sort_order: parsed.data.sortOrder,
  });
  if (error) return { error: error.message };
  revalidateCourseGrades(parsed.data.courseId);
  return null;
}

export async function updateManualItem(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const itemId = z.uuid().parse(formData.get("itemId"));
  const parsed = manualItemSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    pointsPossible: formData.get("pointsPossible") ?? 100,
    categoryId: formData.get("categoryId") ?? "",
    sortOrder: formData.get("sortOrder") ?? 0,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase
    .from("manual_grade_items")
    .update({
      title: parsed.data.title,
      points_possible: parsed.data.pointsPossible,
      category_id: parsed.data.categoryId || null,
      sort_order: parsed.data.sortOrder,
    })
    .eq("id", itemId)
    .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidateCourseGrades(parsed.data.courseId);
  return null;
}

/** Soft delete. Already-entered scores survive in the DB but stop counting. */
export async function deleteManualItem(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const itemId = z.uuid().parse(formData.get("itemId"));
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "manual_grade_item",
    p_id: itemId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidateCourseGrades(courseId);
}

// ── Scoring a manual item, straight from the gradebook grid ────────────────

const manualScoreSchema = z.object({
  courseId: z.uuid(),
  itemId: z.uuid(),
  studentId: z.uuid(),
  /** "" clears the score back to ungraded — the only "delete" this table has. */
  score: z.string().trim(),
});

export async function scoreManualItem(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = manualScoreSchema.safeParse({
    courseId: formData.get("courseId"),
    itemId: formData.get("itemId"),
    studentId: formData.get("studentId"),
    score: formData.get("score") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { profile } = await requireCourseInstructor(parsed.data.courseId);

  let score: number | null = null;
  if (parsed.data.score !== "") {
    const n = Number(parsed.data.score);
    if (!Number.isFinite(n) || n < 0) return { error: "Score must be ≥ 0" };
    score = n;
  }

  const supabase = await createClient();
  // Server-side cap (mirrors gradeSubmission): a typo must not push a >100%
  // score into every weighted average. Also re-checks course ownership of the
  // item, so a forged itemId from another course is rejected here, not by RLS
  // alone (an admin passes RLS for every course).
  const { data: item } = await supabase
    .from("manual_grade_items")
    .select("id, points_possible, course_id")
    .eq("id", parsed.data.itemId)
    .eq("course_id", parsed.data.courseId)
    .maybeSingle();
  if (!item) return { error: "That grade item is not part of this course" };
  if (score != null && score > Number(item.points_possible)) {
    return { error: `Score cannot exceed ${item.points_possible} points` };
  }

  const { error } = await supabase.from("manual_grades").upsert(
    {
      item_id: parsed.data.itemId,
      student_id: parsed.data.studentId,
      score,
      graded_by: profile.id,
      graded_at: score == null ? null : new Date().toISOString(),
    },
    { onConflict: "item_id,student_id" }
  );
  if (error) return { error: error.message };
  revalidateCourseGrades(parsed.data.courseId);
  return null;
}
