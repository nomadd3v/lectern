/**
 * Payment entitlement: how many lessons of a course a student has paid for. Pure.
 *
 * Every installment unlocks the next four weeks of lessons (migration 048 stamps the
 * cumulative `lessons_through` on each row at charge time). This sits NEXT TO the
 * date lock in lib/pacing.ts and the two combine: a lesson opens only when neither
 * lock holds. RLS enforces none of it (ADR-021); only Stream video is truly gated.
 *
 * Rules, in order (Infinity = every lesson):
 *   unbilled course                           -> all   (billing_enabled false)
 *   waived classification                     -> all
 *   a paid pay-in-full row                    -> all
 *   a paid LEGACY row (plan null)             -> all   (paid under the old $240 model; kept)
 *   no tier on the enrolment and no installment row -> all  (never started the new model:
 *                                                      unchanged from today, so current
 *                                                      unpaid enrolees keep what they see)
 *   otherwise paid installments                -> max(4 x paid count, max lessons_through);
 *                                                the last installment (covers 16) -> all
 */

import { COURSE_WEEKS, INSTALMENT_WEEKS } from "@/lib/pricing";
import type { LessonAccess } from "@/lib/pacing";

export type EntitlementRow = {
  status: string;
  plan: string | null;
  instalment_no: number | null;
  lessons_through: number | null;
};

export type EntitlementInput = {
  billingEnabled: boolean;
  waived: boolean;
  /** enrollments.tier; null = legacy or not chosen. */
  tier: string | null;
  /** The student's non-deleted kind='course' payment rows for THIS course (any status). */
  rows: readonly EntitlementRow[];
};

export function paidLessonCount(i: EntitlementInput): number {
  if (!i.billingEnabled || i.waived) return Infinity;
  const paid = i.rows.filter((r) => r.status === "paid");
  if (paid.some((r) => r.plan === "full" || r.plan === null)) return Infinity;
  const installments = paid.filter((r) => r.plan === "instalment");
  const engaged = i.tier != null || i.rows.some((r) => r.plan != null);
  if (!engaged) return Infinity;
  const covered = Math.max(
    installments.length * INSTALMENT_WEEKS,
    ...installments.map((r) => r.lessons_through ?? 0),
    0
  );
  return covered >= COURSE_WEEKS ? Infinity : covered;
}

export type PayLockedAccess = LessonAccess & { lockedBy: "date" | "payment" | null };

/**
 * Overlay the payment lock on date-lock access (lessonAccess output). Lesson k (0-based,
 * same ordered list) is payment-locked when k >= entitled. A lesson locked by both keeps
 * its date reason (it opens on that date once paid).
 */
export function applyEntitlement(
  access: Map<string, LessonAccess>,
  lessonIds: readonly string[],
  entitled: number
): Map<string, PayLockedAccess> {
  const out = new Map<string, PayLockedAccess>();
  lessonIds.forEach((id, k) => {
    const a = access.get(id) ?? { unlocksOn: null, locked: false };
    if (a.locked) out.set(id, { ...a, lockedBy: "date" });
    else if (k >= entitled) out.set(id, { ...a, locked: true, lockedBy: "payment" });
    else out.set(id, { ...a, lockedBy: null });
  });
  return out;
}
