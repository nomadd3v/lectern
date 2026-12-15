"use server";

/**
 * Checkout for course fees (ADR-012; tiers and installments 2026-12-08). Embedded PayArc
 * hosted-fields rail only: the browser tokenizes the card, a server action re-derives
 * the amount SERVER-SIDE from the price sheet in lib/pricing.ts (never trusting the
 * client), records a 'pending' row, charges the token, and flips the row to 'paid' with
 * the service role. Every fee is non-refundable (installments already paid included) and
 * the payer must tick the acknowledgment (stored as `terms_accepted_at`).
 *
 * A course is bought as LIVE or RECORDED, in full or as four installments; each
 * installment unlocks the next four weeks of lessons (lib/entitlement.ts). The
 * registration fee is retired: nothing here charges it.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { requireAdmin, requireApproved } from "@/lib/auth";
import type { FormState } from "@/lib/actions/auth";
import {
  adminFeeForCharge,
  classificationWaived,
  isPlan,
  isTier,
  liveOpen,
  nextCharge,
  perWeekCents,
  type ChargePlan,
  type Plan,
  type Tier,
} from "@/lib/pricing";
import { todayEastern } from "@/lib/pacing";
import { scheduleBasis } from "@/lib/course-billing";
import { SITE_URL, sendMetaEvent } from "@/lib/meta-capi";
import { purchaseEventId } from "@/lib/meta-capi-payload";
import { getStudentBilling } from "@/lib/student-billing";
import {
  createCharge,
  payarcConfigured,
  AvsBlockedError,
  refundCharge,
  voidCharge,
} from "@/lib/payarc";

/**
 * Run a service-role write that MUST land, and say so if it doesn't.
 *
 * Every post-PayArc update here records money that has already moved. They were
 * all written as bare `await …update(…)`, which discards both the error and the
 * row count — so a write that matched zero rows was indistinguishable from one
 * that worked, and a student could be charged with the row still reading
 * 'pending' forever. `.select("id")` is what makes the count observable at all:
 * without it Supabase returns no rows and "0 updated" cannot be detected.
 *
 * Returns whether exactly one row landed. Callers decide what to tell the payer;
 * the failure is always logged, because a silent one is the whole bug.
 */
async function landed(
  label: string,
  query: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
): Promise<boolean> {
  const { data, error } = await query;
  const rows = data?.length ?? 0;
  if (error || rows !== 1) {
    console.error(
      `[payments] ${label} did not land: ${error ? error.message : `${rows} rows matched`}`
    );
    return false;
  }
  return true;
}

/** Shown when a second submit hits the in-flight/paid unique index. */
const DUPLICATE_IN_FLIGHT =
  "A payment for this is already being processed. Don’t pay again — contact the seminary office if it doesn’t clear.";

export type ChargeResult = { ok: true } | { ok: false; message: string };

const NOT_READY =
  "Online payment isn’t fully set up yet — the seminary will follow up with payment instructions.";

const TERMS_REQUIRED =
  "Please tick the box to confirm you understand the fees are non-refundable.";

/** The checkbox must be literally true; the server stamps the time itself. */
const termsSchema = z.literal(true, { error: TERMS_REQUIRED });

const courseSchema = z.object({
  token: z.string().min(1),
  courseId: z.uuid("Pick a course"),
  tier: z.enum(["live", "recorded"], { error: "Pick Live or Recorded" }),
  plan: z.enum(["full", "instalment"], { error: "Pick how you want to pay" }),
  termsAccepted: termsSchema,
});

/**
 * The charge itself. The caller has already gated, validated, and derived the charge
 * server-side; this records a 'pending' row, charges the token with the merchant key,
 * and — only if PayArc reports the charge captured — flips the row to 'paid' via the
 * service role (RLS has no self-serve 'paid' path). The charge is our own authenticated
 * call, so its result is trusted directly (no webhook/re-fetch needed for the happy path).
 */
async function runCharge(args: {
  studentId: string;
  token: string;
  courseId: string;
  charge: ChargePlan;
}): Promise<ChargeResult> {
  const amountCents = args.charge.amountCents;
  if (!payarcConfigured()) return { ok: false, message: NOT_READY };
  // The row advances only through the service role (RLS blocks a self-serve
  // flip). Without it we could take money and never be able to record it — so
  // refuse BEFORE charging rather than charge and lose the result.
  if (!serviceConfigured()) return { ok: false, message: NOT_READY };
  const svc = createServiceClient();
  const supabase = await createClient();

  const { data: row, error: insErr } = await supabase
    .from("registration_payments")
    .insert({
      student_id: args.studentId,
      kind: "course",
      course_id: args.courseId,
      amount_cents: amountCents,
      tier: args.charge.tier,
      plan: args.charge.plan,
      instalment_no: args.charge.instalmentNo,
      lessons_through: args.charge.lessonsThrough,
      admin_fee_cents: args.charge.adminFeeCents,
      status: "pending",
      terms_accepted_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (insErr?.code === "23505") {
    // Migration 043's partial unique index (one pending-or-paid row per
    // student/course/instalment): a double-submit lost the race. Nothing was charged.
    return { ok: false, message: DUPLICATE_IN_FLIGHT };
  }
  if (insErr || !row) {
    return { ok: false, message: "Couldn’t start the charge — please try again." };
  }

  let charge: Awaited<ReturnType<typeof createCharge>>;
  try {
    charge = await createCharge({
      tokenId: args.token,
      amountCents,
      reference: row.id,
    });
  } catch (err) {
    // An AVS block is the one refusal we know moved no money (no charge, no
    // hold), so the row can be closed out and the payer told to fix the ZIP —
    // leaving it 'pending' would lock them out for a typo.
    if (err instanceof AvsBlockedError) {
      await landed(
        `mark ${row.id} failed (AVS block)`,
        svc
          .from("registration_payments")
          .update({ status: "failed" })
          .eq("id", row.id)
          .select("id")
      );
      revalidatePath("/billing");
      return {
        ok: false,
        message:
          "The billing ZIP code didn’t match the card. Please check it and try again — you weren’t charged.",
      };
    }
    // Any other errored call (timeout/5xx/422) may still have moved money on
    // PayArc's side — we cannot know. Leave the row 'pending' for reconciliation
    // rather than asserting 'failed', and never claim success.
    return {
      ok: false,
      message:
        "We couldn’t confirm that payment. Do not retry — contact the seminary office so we can check before you’re charged twice.",
    };
  }

  // Settled in full: the only path that may be marked paid.
  if (charge.paid) {
    const ok = await landed(
      `mark ${row.id} paid (charge ${charge.chargeId})`,
      svc
        .from("registration_payments")
        .update({
          status: "paid",
          payarc_charge_id: charge.chargeId,
          paid_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .select("id")
    );
    revalidatePath("/billing");
    revalidatePath("/admin/payments");
    if (ok) {
      // Online card charge settled: server-side Purchase for Meta CAPI. This runs
      // inside the payer's server action, so IP/UA/_fbp/_fbc are available. The
      // offline/admin path (recordOfflinePayment) deliberately never calls this.
      let email: string | null = null;
      try {
        const { data: prof } = await svc
          .from("profiles")
          .select("email")
          .eq("id", args.studentId)
          .maybeSingle();
        email = prof?.email ?? null;
      } catch {
        // email only improves match quality
      }
      await sendMetaEvent({
        eventName: "Purchase",
        eventId: purchaseEventId(row.id),
        eventSourceUrl: `${SITE_URL}/billing`,
        email,
        externalId: args.studentId,
        value: amountCents / 100,
        currency: "USD",
      });
    }
    if (!ok) {
      // The money moved and the record didn't. Never report success — the payer
      // would see 'unpaid' and pay twice. The charge id is in the log above.
      return {
        ok: false,
        message:
          "Your payment went through, but we couldn’t record it. Please do NOT pay again — contact the seminary office and we’ll sort it out.",
      };
    }
    return { ok: true };
  }

  // Money may be on the card without being settled — an authorization hold, or
  // a partial approval for less than we billed. Neither is 'paid', and neither
  // is 'failed': marking them failed is how a charged student shows unpaid.
  // Keep the row 'pending', always record the charge id, and tell them the
  // truth rather than "try another card".
  if (charge.authorizedNotCaptured || charge.partialCents != null) {
    await landed(
      `record charge id on ${row.id}`,
      svc
        .from("registration_payments")
        .update({ payarc_charge_id: charge.chargeId })
        .eq("id", row.id)
        .select("id")
    );
    revalidatePath("/billing");
    return {
      ok: false,
      message:
        "Your card was authorized but the payment hasn’t settled. Don’t pay again — the seminary office will confirm it and follow up.",
    };
  }

  // A genuine decline: no money moved.
  await landed(
    `mark ${row.id} failed`,
    svc
      .from("registration_payments")
      .update({ status: "failed", payarc_charge_id: charge.chargeId })
      .eq("id", row.id)
      .select("id")
  );
  revalidatePath("/billing");
  // D0008 "Possible Duplicate Request": PayArc refuses a second charge of the
  // same amount on this merchant within a short window, whoever the payer is.
  // It is not a card problem, and the same card succeeds a minute later.
  if (charge.failureCode === "D0008") {
    return {
      ok: false,
      message:
        "The payment processor is busy with another payment of the same amount. You weren’t charged — please wait a minute and try again.",
    };
  }
  return {
    ok: false,
    message: charge.failureMessage
      ? `The card was declined: ${charge.failureMessage}`
      : "The charge didn’t go through. Please try a different card or contact the office.",
  };
}

/**
 * Pay ONE charge for a course the student is enrolled in: the pay-in-full price, or the
 * next installment. Gate (approved student) -> zod -> enrollment and billing switch ->
 * tier/plan rules -> Live mid-course cut-off -> amount derived server-side from the price
 * sheet (never from the request) -> reject a duplicate paid or in-flight row -> PayArc
 * charge via the token rail. Paying the remaining installments early is allowed at the
 * remaining installment amounts (no discount): it is just the next installment, now.
 */
export async function startCoursePayment(input: {
  token: string;
  courseId: string;
  tier: string;
  plan: string;
  termsAccepted: boolean;
}): Promise<ChargeResult> {
  const profile = await requireApproved();
  const parsed = courseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const { courseId } = parsed.data;
  const tier: Tier = parsed.data.tier;
  const plan: Plan = parsed.data.plan;
  if (!isTier(tier) || !isPlan(plan)) return { ok: false, message: "Pick a tier and a plan." };

  const supabase = await createClient();
  const billing = await getStudentBilling(supabase, profile.id);
  if (classificationWaived(billing.classification)) {
    return { ok: false, message: "Your fees are waived — there’s nothing to pay." };
  }

  // Scope by student explicitly: an admin's SELECT sees EVERY row. Only an
  // ACTIVE enrollment is billable (not dropped, not completed).
  // Service role: upcoming courses are 'draft' and RLS hides them from
  // enrolled students, which would null this join. Server-only, filtered to the
  // authed student's own ACTIVE enrollment; only billing facts are read.
  if (!serviceConfigured()) return { ok: false, message: NOT_READY };
  const svc = createServiceClient();
  const { data: enrollment } = await svc
    .from("enrollments")
    .select("id, tier, courses(billing_enabled, starts_on, deleted_at)")
    .eq("student_id", profile.id)
    .eq("course_id", courseId)
    .eq("status", "active")
    .is("completed_at", null)
    .maybeSingle();
  if (!enrollment) {
    return { ok: false, message: "You’re not enrolled in that course." };
  }
  if (!enrollment.courses?.billing_enabled || enrollment.courses.deleted_at) {
    return { ok: false, message: "This course has no online course fee." };
  }

  const { data: existing } = await supabase
    .from("registration_payments")
    .select("id, status, tier, plan, instalment_no, lessons_through")
    .eq("student_id", profile.id)
    .eq("kind", "course")
    .eq("course_id", courseId)
    .in("status", ["paid", "pending"])
    .is("deleted_at", null);
  const rows = existing ?? [];
  const paid = rows.filter((r) => r.status === "paid");

  // Paid in full, or paid under the old model (plan null): nothing more to pay.
  if (paid.some((r) => r.plan === "full" || r.plan === null)) {
    return { ok: false, message: "This course is already paid." };
  }
  // The tier is chosen once and locked after the first paid row.
  const lockedTier = paid.find((r) => r.tier)?.tier ?? (paid.length > 0 ? enrollment.tier : null);
  if (lockedTier && lockedTier !== tier) {
    return {
      ok: false,
      message: `You started this course as ${lockedTier === "live" ? "Live" : "Recorded"} and the tier can’t change after the first payment.`,
    };
  }
  // Live opens with the March 2027 semester: no NEW Live purchase before then. A student
  // already locked to Live (a paid row) is allowed through to finish their installments.
  if (tier === "live" && lockedTier !== "live" && !liveOpen(todayEastern())) {
    return {
      ok: false,
      message: `Live classes with Pastor Rivera begin in March 2027. Until then, choose Recorded.`,
    };
  }
  // No mixing pay-in-full with installments.
  if (rows.length > 0 && rows.some((r) => r.plan !== plan)) {
    return {
      ok: false,
      message:
        "You’ve already started a different payment plan for this course. Finish it, or contact the seminary office.",
    };
  }

  // Schedule basis (shared with the billing page): a Live joiner's schedule is fixed by the
  // week they JOINED, and a first Live payment after week 6 is refused.
  const basis = scheduleBasis({
    tier,
    rows,
    startsOn: enrollment.courses.starts_on,
    today: todayEastern(),
  });
  if (basis.joinClosed) {
    return {
      ok: false,
      message:
        "Joining this Live course closed two weeks before the midterm. Contact the seminary office about the next live course, or choose Recorded.",
    };
  }
  const releasedWeeks = basis.releasedWeeks;

  const charge = nextCharge({
    tier,
    plan,
    releasedWeeks,
    paidNos: paid.map((r) => r.instalment_no).filter((n): n is number => n != null),
  });
  if (!charge) return { ok: false, message: "All installments for this course are already paid." };

  // Reject a duplicate BEFORE charging: a pending row for this same installment means a
  // charge is in flight (migration 048's unique index would also refuse it).
  const open = rows.find((r) => (r.instalment_no ?? 0) === (charge.instalmentNo ?? 0));
  if (open) {
    return {
      ok: false,
      message: open.status === "paid" ? "That payment is already recorded." : DUPLICATE_IN_FLIGHT,
    };
  }

  const result = await runCharge({ studentId: profile.id, token: parsed.data.token, courseId, charge });
  if (result.ok && !enrollment.tier) {
    // Record the tier on the enrolment (service role: students cannot update enrolments).
    await landed(
      `set tier on enrolment ${enrollment.id}`,
      svc.from("enrollments").update({ tier }).eq("id", enrollment.id).is("tier", null).select("id")
    );
    revalidatePath(`/courses/${courseId}`);
  }
  return result;
}

/**
 * Admin reversal of a payment (ADR-002: nothing is deleted — a reversal is a
 * status change plus PayArc's own record). Void reverses a same-day charge
 * before batch; refund reverses one that has already batched. PayArc rejects
 * the wrong one, so try void first and fall back to refund.
 *
 * Admin-only: refunds move real money. The row is updated with the service role
 * because 'refunded' is a settled state, not a self-serve edit.
 */
export type ReversalResult = { ok: true; via: "void" | "refund" } | { ok: false; message: string };

export async function reversePayment(paymentId: string): Promise<ReversalResult> {
  await requireAdmin();
  if (!payarcConfigured()) {
    return { ok: false, message: "PayArc isn’t configured on this deployment." };
  }
  if (!serviceConfigured()) {
    return { ok: false, message: "Service role isn’t configured — cannot record the reversal." };
  }

  const supabase = await createClient();
  const { data: row } = await supabase
    .from("registration_payments")
    .select("id, status, payarc_charge_id, amount_cents")
    .eq("id", paymentId)
    .maybeSingle();
  if (!row) return { ok: false, message: "Payment not found." };
  if (!row.payarc_charge_id) {
    return { ok: false, message: "No PayArc charge is recorded against this payment." };
  }
  if (row.payarc_charge_id.startsWith("offline:")) {
    return { ok: false, message: "This was recorded by hand, not charged through PayArc — nothing to void." };
  }
  if (row.status === "refunded") {
    return { ok: false, message: "This payment is already reversed." };
  }
  if (row.status !== "paid") {
    return { ok: false, message: "Only a settled (paid) payment can be reversed." };
  }

  let via: "void" | "refund";
  try {
    await voidCharge(row.payarc_charge_id);
    via = "void";
  } catch {
    try {
      await refundCharge(row.payarc_charge_id, row.amount_cents);
      via = "refund";
    } catch (e) {
      // Never record a reversal we didn't achieve.
      return {
        ok: false,
        message: `PayArc rejected both void and refund: ${
          e instanceof Error ? e.message.slice(0, 160) : "unknown error"
        }`,
      };
    }
  }

  // Only a 'paid' row may become 'refunded' (conditional update, so two admins
  // racing cannot both record it), and the write is checked like every other
  // post-PayArc write: money has moved, so a silent no-op is never acceptable.
  const recorded = await landed(
    `mark ${row.id} refunded (${via})`,
    createServiceClient()
      .from("registration_payments")
      .update({ status: "refunded" })
      .eq("id", row.id)
      .eq("status", "paid")
      .select("id")
  );
  revalidatePath("/billing");
  revalidatePath("/admin/payments");
  if (!recorded) {
    return {
      ok: false,
      message: `PayArc ${via} succeeded but the payment row could not be marked refunded. Do NOT reverse again — fix the row by hand.`,
    };
  }
  return { ok: true, via };
}

// ── admin: record a payment collected outside PayArc ─────────────────────────
// Example sometimes collects by cash or check (and via an external giving platform while the PayArc rail is
// dark). Those payments can never reconcile themselves, so without this the portal shows
// every paying student as unpaid forever, and staff have no roster of who has settled.
//
// Deliberately service-role: RLS gives no one an INSERT-as-paid path (that is the
// whole point of the PayArc confirmation flow), so the admin gate here IS the
// control. The external reference is stored in payarc_charge_id behind an
// `offline:` prefix — there is no note column, and the prefix can never collide
// with a real PayArc charge id (`ch_…`). Course payments only: the registration fee is retired.
const offlinePaymentSchema = z
  .object({
    studentId: z.uuid("Pick a student"),
    courseId: z.uuid("Pick the course this payment is for"),
    tier: z.enum(["live", "recorded"], { error: "Pick Live or Recorded" }),
    plan: z.enum(["full", "instalment"], { error: "Pick how it was paid" }),
    instalmentNo: z.coerce.number<number>().int().min(1).max(4).optional(),
    // Lessons this payment unlocks, cumulative. Blank = 4 per installment number.
    lessonsThrough: z.coerce.number<number>().int().min(1).max(64).optional(),
    amountDollars: z.coerce
      .number<number>("Enter an amount in dollars")
      .min(0, "Amount can't be negative"),
    // Who the money came from. "scholarship" = Example moved it from its own
    // accounts to cover the student's course fee (migration 035).
    fundedBy: z.enum(["student", "scholarship"]).default("student"),
    reference: z.string().trim().max(120).optional(),
    paidOn: z.string().trim().optional(),
  })
  .refine((d) => d.plan !== "instalment" || d.instalmentNo != null, {
    message: "Pick which installment (1-4) this is",
    path: ["instalmentNo"],
  });

export async function recordOfflinePayment(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const admin = await requireAdmin();
  if (!serviceConfigured()) {
    return { error: "Server isn't configured to record payments (service key missing)." };
  }

  const parsed = offlinePaymentSchema.safeParse({
    studentId: formData.get("studentId"),
    courseId: formData.get("courseId") ?? undefined,
    tier: formData.get("tier") ?? undefined,
    plan: formData.get("plan") ?? undefined,
    instalmentNo: formData.get("instalmentNo") || undefined,
    lessonsThrough: formData.get("lessonsThrough") || undefined,
    amountDollars: formData.get("amountDollars"),
    fundedBy: formData.get("fundedBy") ?? undefined,
    reference: formData.get("reference") ?? undefined,
    paidOn: formData.get("paidOn") ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  // An empty date input posts "" — treat that as "today", not an invalid date.
  let paidAt = new Date();
  if (parsed.data.paidOn) {
    const d = new Date(`${parsed.data.paidOn}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return { error: "That date isn't valid." };
    paidAt = d;
  }

  const svc = createServiceClient();
  const d = parsed.data;
  const isInstalment = d.plan === "instalment";
  const amountCents = Math.round(d.amountDollars * 100);
  const lessonsThrough = isInstalment ? (d.lessonsThrough ?? (d.instalmentNo ?? 1) * 4) : 16;
  const { error } = await svc.from("registration_payments").insert({
    // Service role has no JWT user, so the column default cannot see the tenant: stamp it.
    tenant_id: admin.tenant_id,
    student_id: parsed.data.studentId,
    kind: "course",
    course_id: d.courseId,
    amount_cents: amountCents,
    tier: d.tier,
    plan: d.plan,
    instalment_no: isInstalment ? (d.instalmentNo ?? null) : null,
    lessons_through: lessonsThrough,
    admin_fee_cents: adminFeeForCharge(d.tier, d.plan, amountCents, amountCents / perWeekCents(d.tier, "instalment")),
    currency: "usd",
    status: "paid",
    funded_by: d.fundedBy,
    paid_at: paidAt.toISOString(),
    payarc_charge_id: `offline:${parsed.data.reference || "recorded by admin"}`,
  });
  if (error) {
    // The partial unique indexes (student, course, installment) guard against double-recording.
    if (error.code === "23505") {
      return { error: "That student is already marked paid for this course (or this installment)." };
    }
    return { error: error.message };
  }

  revalidatePath("/admin/payments");
  revalidatePath("/billing");
  return null;
}
