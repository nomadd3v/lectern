// Library module: entitlement server.
import "server-only";
import { paidLessonCount } from "@/lib/entitlement";
import { classificationWaived } from "@/lib/pricing";
import { getStudentBilling } from "@/lib/student-billing";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * How many lessons of each course this student has paid for (Infinity = all), read under
 * the student's OWN RLS session (own enrolment tier, own payment rows, own classification,
 * the course's billing switch). Courses missing from the result are not billed. Staff and
 * view-as-student never call this. See lib/entitlement.ts for the rules.
 */
export async function loadEntitlements(
  supabase: Supabase,
  studentId: string,
  courseIds: string[]
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (courseIds.length === 0) return out;
  const [{ data: courses }, { data: enrollments }, { data: payments }, billing] = await Promise.all([
    supabase.from("courses").select("id, billing_enabled").in("id", courseIds),
    supabase
      .from("enrollments")
      .select("course_id, tier")
      .eq("student_id", studentId)
      .in("course_id", courseIds),
    supabase
      .from("registration_payments")
      .select("course_id, status, plan, instalment_no, lessons_through")
      .eq("student_id", studentId)
      .eq("kind", "course")
      .in("course_id", courseIds)
      .is("deleted_at", null),
    getStudentBilling(supabase, studentId),
  ]);
  const waived = classificationWaived(billing.classification);
  const billed = new Map((courses ?? []).map((c) => [c.id, c.billing_enabled]));
  const tierOf = new Map((enrollments ?? []).map((e) => [e.course_id, e.tier]));
  for (const id of courseIds) {
    out.set(
      id,
      paidLessonCount({
        billingEnabled: billed.get(id) === true,
        waived,
        tier: tierOf.get(id) ?? null,
        rows: (payments ?? []).filter((p) => p.course_id === id),
      })
    );
  }
  return out;
}
