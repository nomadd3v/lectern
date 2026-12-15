/**
 * A student's tuition classification, read server-side.
 *
 * The discount is money, so where it comes from matters: it is an OFFICE
 * decision stored in `lectern.student_billing` (migration 034) and set by an
 * admin. It is never derived from the student's own application answers (the
 * old `auditMemberEligible` did that, and could not express eldership), and
 * never taken from the browser.
 *
 * A student with no row is `standard` — the default is always full price, so a
 * missing row can only ever overcharge, never undercharge.
 *
 * Confidentiality (the client: the leadership rate "is not for anyone else to see")
 * is enforced by RLS: `student_billing_select` is own-row-or-admin. Instructors
 * cannot read it at all, so no UI decision is load-bearing here.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import type { TuitionClassification } from "@/lib/pricing";

export type StudentBilling = {
  classification: TuitionClassification;
  monthlyRateOverrideCents: number | null;
  payarcPlanId: string | null;
};

export const DEFAULT_BILLING: StudentBilling = {
  classification: "standard",
  monthlyRateOverrideCents: null,
  payarcPlanId: null,
};

export async function getStudentBilling(
  supabase: SupabaseClient<Database, "lectern">,
  studentId: string
): Promise<StudentBilling> {
  const { data } = await supabase
    .from("student_billing")
    .select("classification, monthly_rate_override_cents, payarc_plan_id")
    .eq("student_id", studentId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!data) return DEFAULT_BILLING;
  return {
    classification: data.classification as TuitionClassification,
    monthlyRateOverrideCents: data.monthly_rate_override_cents,
    payarcPlanId: data.payarc_plan_id,
  };
}
