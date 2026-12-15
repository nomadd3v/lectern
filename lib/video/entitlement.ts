/**
 * Who may watch a gated class video (ADR-025). Pure: callers pass facts read under the
 * viewer's own RLS session; nothing here touches the database.
 *
 * Rules, in order:
 *   staff (effective)            -> allowed
 *   no active enrollment and not completed -> "not-enrolled"
 *   alumni (completed_at set)    -> allowed (read-only alumni access, migration 008)
 *   unbilled course (billing off) -> allowed
 *   waived classification        -> allowed
 *   paid kind='course' row       -> allowed (scholarship rows are 'paid', so they pass)
 *
 * Which WEEKS a paid student may open (each installment unlocks four) is the separate lock in
 * lib/entitlement.ts, applied by grantLessonPlayback before this decision.
 *   otherwise                    -> "unpaid", but only when the pay gate is ON
 */

export type PlaybackDecision =
  | { allowed: true }
  | { allowed: false; reason: "not-enrolled" | "unpaid" };

export type EntitlementInput = {
  staff: boolean;
  enrollment: { status: string; completed_at: string | null } | null;
  /** courses.billing_enabled (048). */
  billingEnabled: boolean;
  /** A non-deleted, status='paid', kind='course' payment row for THIS course. */
  hasPaidCourseRow: boolean;
  waived: boolean;
  payGate: boolean;
};

export function decidePlayback(i: EntitlementInput): PlaybackDecision {
  if (i.staff) return { allowed: true };
  const e = i.enrollment;
  if (!e || (e.status !== "active" && !e.completed_at)) {
    return { allowed: false, reason: "not-enrolled" };
  }
  if (e.completed_at) return { allowed: true };
  if (!i.billingEnabled) return { allowed: true };
  if (i.waived) return { allowed: true };
  if (i.hasPaidCourseRow) return { allowed: true };
  return i.payGate ? { allowed: false, reason: "unpaid" } : { allowed: true };
}

/** VIDEO_PAY_GATE is "on" or anything else (off). Ships off. */
export function payGateOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.VIDEO_PAY_GATE === "on";
}
