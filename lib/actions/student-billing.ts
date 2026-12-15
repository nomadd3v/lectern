"use server";

/**
 * Setting a student's tuition classification — the admin side of the client's
 * discount rules (see lib/pricing.ts and migration 034).
 *
 * Admin-only twice over: `requireAdmin()` here, and RLS's own
 * `student_billing_insert_admin` / `_update_admin` underneath it. Instructors
 * cannot read the table at all, which is what keeps the eldership rate private
 * (the client: "that is not for anyone else to see").
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

const schema = z.object({
  studentId: z.uuid(),
  classification: z.enum(["standard", "audit", "audit_member", "leadership", "waived"]),
  // Dollars in the form, cents in the column. Blank = no override.
  overrideDollars: z.string().trim(),
  payarcPlanId: z.string().trim().max(120),
  note: z.string().trim().max(500),
  // Blank fields mean "leave alone", so clearing an override has to be said
  // out loud — see the merge below.
  clearOverride: z.string().optional(),
});

export async function setStudentBilling(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const admin = await requireAdmin();
  const parsed = schema.safeParse({
    studentId: formData.get("studentId"),
    classification: formData.get("classification"),
    overrideDollars: formData.get("overrideDollars") ?? "",
    payarcPlanId: formData.get("payarcPlanId") ?? "",
    note: formData.get("note") ?? "",
    clearOverride: formData.get("clearOverride") ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  let overrideCents: number | null = null;
  if (parsed.data.overrideDollars) {
    const dollars = Number(parsed.data.overrideDollars);
    if (!Number.isFinite(dollars) || dollars < 0) {
      return { error: "The monthly override must be a dollar amount, or blank." };
    }
    overrideCents = Math.round(dollars * 100);
  }

  const supabase = await createClient();

  // This form is one row of a roster, not an edit screen loaded with the
  // student's current values — so a blank optional field means "don't touch",
  // never "erase". Without this, an admin changing someone from Audit to
  // Leadership would silently wipe a negotiated $60/mo override and the PayArc
  // plan behind it, and nothing on screen would say so. Clearing is explicit.
  const { data: existing } = await supabase
    .from("student_billing")
    .select("monthly_rate_override_cents, payarc_plan_id, note")
    .eq("student_id", parsed.data.studentId)
    .maybeSingle();
  const clearing = Boolean(parsed.data.clearOverride);

  const { error } = await supabase.from("student_billing").upsert(
    {
      student_id: parsed.data.studentId,
      classification: parsed.data.classification,
      monthly_rate_override_cents: clearing
        ? null
        : (overrideCents ?? existing?.monthly_rate_override_cents ?? null),
      payarc_plan_id: clearing
        ? null
        : (parsed.data.payarcPlanId || existing?.payarc_plan_id || null),
      note: parsed.data.note || existing?.note || null,
      set_by: admin.id,
    },
    { onConflict: "student_id" }
  );
  if (error) return { error: error.message };

  revalidatePath("/admin/payments");
  revalidatePath("/billing");
  return null;
}
