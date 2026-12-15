// Library module: student grades.
import "server-only";
import {
  buildGradedItems,
  courseGradeInputs,
  type CourseGradeInputs,
  type StudentGradeData,
} from "@/lib/gradebook";
import { courseGrade, type GradeCategory, type GradedItem } from "@/lib/grades";
import { createClient } from "@/lib/supabase/server";

/**
 * A student's graded items for one course (their own rows only — RLS enforces
 * this regardless of the studentId passed).
 */
export type CompletedCourse = {
  enrollmentId: string;
  courseId: string;
  courseTitle: string;
  instructorName: string;
  completedAt: string;
  finalPct: number | null;
};

/**
 * A student's completed courses (completed_at stamped, ADR-005) with the
 * live-computed final grade. RLS scopes reads: a student gets their own,
 * an admin gets anyone's.
 */
export async function completedCourses(
  studentId: string
): Promise<CompletedCourse[]> {
  const supabase = await createClient();
  const { data: enrollments } = await supabase
    .from("enrollments")
    .select(
      "id, course_id, completed_at, courses(title, profiles:member_directory!courses_instructor_id_fkey(full_name))"
    )
    .eq("student_id", studentId)
    .not("completed_at", "is", null)
    .order("completed_at", { ascending: false });

  const out: CompletedCourse[] = [];
  for (const e of enrollments ?? []) {
    if (!e.courses || !e.completed_at) continue;
    const { items, categories } = await studentCourseGrades(
      e.course_id,
      studentId
    );
    out.push({
      enrollmentId: e.id,
      courseId: e.course_id,
      courseTitle: e.courses.title,
      instructorName: e.courses.profiles?.full_name ?? "—",
      completedAt: e.completed_at,
      // courseGrade falls through to the flat average when the course has no
      // categories — a transcript printed before ADR-017 reads identically.
      finalPct: courseGrade(items, categories),
    });
  }
  return out;
}

export type StudentCourseGrades = {
  items: GradedItem[];
  categories: GradeCategory[];
  inputs: CourseGradeInputs;
};

/**
 * One student's graded items for a course PLUS the course's weighting scheme.
 * Callers pass both into courseGrade()/categoryResults(); never average the
 * items by hand.
 */
export async function studentCourseGrades(
  courseId: string,
  studentId: string
): Promise<StudentCourseGrades> {
  const supabase = await createClient();
  const inputs = await courseGradeInputs(courseId);
  const base = await createClient();

  const [{ data: subs }, { data: attempts }, { data: manual }] =
    await Promise.all([
      base
        .from("submissions")
        .select("assignment_id, score")
        .eq("student_id", studentId),
      base
        .from("quiz_attempts")
        .select("quiz_id, score, total")
        .eq("student_id", studentId),
      supabase
        .from("manual_grades")
        .select("item_id, score")
        .eq("student_id", studentId),
    ]);

  const data: StudentGradeData = {
    submissions: new Map(
      (subs ?? []).map((s) => [s.assignment_id, { score: s.score }])
    ),
    attempts: new Map(),
    manual: new Map(
      (manual ?? []).map((m) => [
        m.item_id,
        { score: m.score == null ? null : Number(m.score) },
      ])
    ),
  };
  for (const a of attempts ?? []) {
    const list = data.attempts.get(a.quiz_id) ?? [];
    list.push({ score: a.score, total: a.total });
    data.attempts.set(a.quiz_id, list);
  }

  return {
    items: buildGradedItems(inputs, data),
    categories: inputs.categories,
    inputs,
  };
}

/** Back-compat convenience for callers that only want the item list. */
export async function studentCourseItems(
  courseId: string,
  studentId: string
): Promise<GradedItem[]> {
  return (await studentCourseGrades(courseId, studentId)).items;
}
