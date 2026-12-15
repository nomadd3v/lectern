// Library module: gradebook.
import "server-only";
import { createClient } from "@/lib/supabase/server";
import {
  bestQuizPct,
  courseGrade,
  passStatus,
  type GradeCategory,
  type GradedItem,
  type PassStatus,
  type RequiredItemStatus,
} from "@/lib/grades";
import type { Database } from "@/lib/supabase/types";

type Tables = Database["lectern"]["Tables"];
// Only the columns each select actually asks for — a full Row would not match.
type AssignmentCategoryRow = Pick<
  Tables["assignments"]["Row"],
  "id" | "course_id" | "title" | "points_possible" | "category_id" | "created_at"
>;
type QuizCategoryRow = Pick<
  Tables["quizzes"]["Row"],
  "id" | "course_id" | "title" | "category_id" | "created_at"
>;
type ManualGradeItemRow = Tables["manual_grade_items"]["Row"];

/**
 * The per-course shape every grade surface needs: the weighted categories and
 * the three kinds of graded item, each already carrying its category_id.
 * Loading it in ONE place is what keeps the gradebook, /grades, transcripts,
 * and certificates from drifting apart (ADR-017).
 *
 * Soft-deleted rows are absent by RLS, not by a filter here — a deleted
 * assignment/quiz/category/manual item simply stops existing for the grade.
 */
export type CourseGradeInputs = {
  categories: GradeCategory[];
  assignments: AssignmentCategoryRow[];
  quizzes: QuizCategoryRow[];
  manualItems: ManualGradeItemRow[];
};

export async function courseGradeInputs(
  courseId: string
): Promise<CourseGradeInputs> {
  const supabase = await createClient();
  const [{ data: categories }, { data: assignments }, { data: quizzes }, { data: manualItems }] =
    await Promise.all([
      supabase
        .from("grade_categories")
        .select("*")
        .eq("course_id", courseId)
        .order("sort_order")
        .order("name"),
      supabase
        .from("assignments")
        .select("id, course_id, title, points_possible, category_id, created_at")
        .eq("course_id", courseId)
        .order("created_at"),
      supabase
        .from("quizzes")
        .select("id, course_id, title, category_id, created_at")
        .eq("course_id", courseId)
        .order("created_at"),
      supabase
        .from("manual_grade_items")
        .select("*")
        .eq("course_id", courseId)
        .order("sort_order")
        .order("created_at"),
    ]);

  return {
    categories: (categories ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      weight: Number(c.weight),
      sortOrder: c.sort_order,
    })),
    assignments: assignments ?? [],
    quizzes: quizzes ?? [],
    manualItems: (manualItems ?? []).map((m) => ({
      ...m,
      points_possible: Number(m.points_possible),
    })),
  };
}

/** Just the categories — for surfaces that only need the weighting scheme. */
export async function courseCategories(
  courseId: string
): Promise<GradeCategory[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("grade_categories")
    .select("*")
    .eq("course_id", courseId)
    .order("sort_order")
    .order("name");
  return (data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    weight: Number(c.weight),
    sortOrder: c.sort_order,
  }));
}

export type StudentGradeData = {
  /** assignmentId → the student's submission (score null = ungraded). */
  submissions: Map<string, { score: number | null }>;
  /** quizId → that student's attempts. */
  attempts: Map<string, { score: number; total: number }[]>;
  /** manual item id → the student's manual grade (score null = not graded). */
  manual: Map<string, { score: number | null }>;
};

/**
 * Turn one student's raw rows into the ordered GradedItem list the pure math
 * in lib/grades.ts consumes. Shared by the instructor gradebook (per row) and
 * the student's own grade pages, so a student can never see a different
 * number from their instructor.
 */
export function buildGradedItems(
  inputs: CourseGradeInputs,
  data: StudentGradeData
): GradedItem[] {
  const items: GradedItem[] = [];

  for (const a of inputs.assignments) {
    const sub = data.submissions.get(a.id);
    const points = Number(a.points_possible);
    items.push({
      id: a.id,
      kind: "assignment",
      title: a.title,
      categoryId: a.category_id,
      pct: sub?.score != null && points > 0 ? Number(sub.score) / points : null,
      detail:
        sub?.score != null
          ? `${sub.score}/${points}`
          : sub
            ? "submitted, awaiting grade"
            : "not submitted",
    });
  }

  for (const q of inputs.quizzes) {
    const mine = data.attempts.get(q.id) ?? [];
    const best = bestQuizPct(mine);
    items.push({
      id: q.id,
      kind: "quiz",
      title: q.title,
      categoryId: q.category_id,
      pct: best,
      detail:
        best != null
          ? `best of ${mine.length} attempt${mine.length === 1 ? "" : "s"}`
          : "not attempted",
    });
  }

  for (const m of inputs.manualItems) {
    const grade = data.manual.get(m.id);
    const points = Number(m.points_possible);
    items.push({
      id: m.id,
      kind: "manual",
      title: m.title,
      categoryId: m.category_id,
      pct:
        grade?.score != null && points > 0 ? Number(grade.score) / points : null,
      detail:
        grade?.score != null ? `${grade.score}/${points}` : "not graded yet",
    });
  }

  return items;
}

/**
 * Pass status (grade vs the course threshold + required items submitted) for
 * the given students, using the SAME item/grade builders as the gradebook so
 * the roster, the completion action and the gradebook cannot disagree.
 * Instructor-side only: reads every student's rows (staff RLS).
 */
export async function completionStatuses(
  courseId: string,
  thresholdPct: number,
  studentIds: string[]
): Promise<Map<string, PassStatus & { grade: number | null }>> {
  const out = new Map<string, PassStatus & { grade: number | null }>();
  if (studentIds.length === 0) return out;
  const supabase = await createClient();
  const inputs = await courseGradeInputs(courseId);
  const manualIds = inputs.manualItems.map((m) => m.id);

  const [
    { data: submissions },
    { data: attempts },
    { data: manualGrades },
    { data: reqAssignments },
    { data: reqQuizzes },
  ] = await Promise.all([
    supabase
      .from("submissions")
      .select("assignment_id, student_id, score, assignments!inner(course_id)")
      .eq("assignments.course_id", courseId)
      .in("student_id", studentIds),
    supabase
      .from("quiz_attempts")
      .select("quiz_id, student_id, score, total, quizzes!inner(course_id)")
      .eq("quizzes.course_id", courseId)
      .in("student_id", studentIds),
    manualIds.length > 0
      ? supabase
          .from("manual_grades")
          .select("item_id, student_id, score")
          .in("item_id", manualIds)
          .in("student_id", studentIds)
      : Promise.resolve({ data: [] as { item_id: string; student_id: string; score: number | null }[] }),
    supabase
      .from("assignments")
      .select("id, title")
      .eq("course_id", courseId)
      .eq("is_required_for_completion", true),
    supabase
      .from("quizzes")
      .select("id, title")
      .eq("course_id", courseId)
      .eq("is_required_for_completion", true),
  ]);

  for (const studentId of studentIds) {
    const data: StudentGradeData = {
      submissions: new Map(),
      attempts: new Map(),
      manual: new Map(),
    };
    for (const s of submissions ?? []) {
      if (s.student_id === studentId) {
        data.submissions.set(s.assignment_id, { score: s.score });
      }
    }
    for (const q of inputs.quizzes) data.attempts.set(q.id, []);
    for (const a of attempts ?? []) {
      if (a.student_id === studentId) data.attempts.get(a.quiz_id)?.push(a);
    }
    for (const m of manualGrades ?? []) {
      if (m.student_id === studentId) {
        data.manual.set(m.item_id, {
          score: m.score == null ? null : Number(m.score),
        });
      }
    }
    const grade = courseGrade(buildGradedItems(inputs, data), inputs.categories);
    const required: RequiredItemStatus[] = [
      ...(reqAssignments ?? []).map((a) => ({
        title: a.title,
        submitted: data.submissions.has(a.id),
      })),
      ...(reqQuizzes ?? []).map((q) => ({
        title: q.title,
        submitted: (data.attempts.get(q.id)?.length ?? 0) > 0,
      })),
    ];
    out.set(studentId, { ...passStatus(grade, thresholdPct, required), grade });
  }
  return out;
}
