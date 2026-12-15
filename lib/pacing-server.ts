// Library module: pacing server.
import { isPaced, lessonAccess, todayEastern } from "@/lib/pacing";
import { applyEntitlement } from "@/lib/entitlement";
import { loadEntitlements } from "@/lib/entitlement-server";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Which lessons are still locked for this student, across the given courses. Two locks
 * combine: the date lock (ADR-021: only active, not-yet-completed enrollments with a
 * start_on are paced) and the payment lock (each installment opens the next four weeks;
 * lib/entitlement.ts). Staff, completed (alumni) students and legacy unpaced/unbilled
 * enrolments come back with empty sets. `pacedCourseIds` is what due-date handling uses to
 * treat due dates as advisory; `paymentLockedLessonIds` is the subset held by payment only.
 */
export async function loadLessonLocks(
  supabase: Supabase,
  studentId: string,
  courseIds: string[],
  now: Date = new Date()
): Promise<{
  lockedLessonIds: Set<string>;
  pacedCourseIds: Set<string>;
  paymentLockedLessonIds: Set<string>;
}> {
  const lockedLessonIds = new Set<string>();
  const pacedCourseIds = new Set<string>();
  const paymentLockedLessonIds = new Set<string>();
  if (courseIds.length === 0) return { lockedLessonIds, pacedCourseIds, paymentLockedLessonIds };

  const { data: enrollments } = await supabase
    .from("enrollments")
    .select("course_id, start_on, pace")
    .eq("student_id", studentId)
    .eq("status", "active")
    .is("completed_at", null)
    .in("course_id", courseIds);
  const active = enrollments ?? [];
  if (active.length === 0) return { lockedLessonIds, pacedCourseIds, paymentLockedLessonIds };

  const activeIds = active.map((e) => e.course_id);
  const [{ data: lessons }, entitled] = await Promise.all([
    supabase
      .from("lessons")
      .select("id, course_id")
      .in("course_id", activeIds)
      .not("published_at", "is", null)
      .is("deleted_at", null)
      .order("sort_order"),
    loadEntitlements(supabase, studentId, activeIds),
  ]);
  const today = todayEastern(now);
  for (const e of active) {
    if (isPaced(e)) pacedCourseIds.add(e.course_id);
    const ids = (lessons ?? []).filter((l) => l.course_id === e.course_id).map((l) => l.id);
    const access = applyEntitlement(
      lessonAccess(isPaced(e) ? e : null, ids, today),
      ids,
      entitled.get(e.course_id) ?? Infinity
    );
    for (const [id, a] of access) {
      if (!a.locked) continue;
      lockedLessonIds.add(id);
      if (a.lockedBy === "payment") paymentLockedLessonIds.add(id);
    }
  }
  return { lockedLessonIds, pacedCourseIds, paymentLockedLessonIds };
}
