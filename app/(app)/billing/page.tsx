// Page for `/billing`.
import { ManagedContent } from "@/components/managed-content";
import { billingCopy } from "@/lib/managed-content/pages/billing";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireApproved } from "@/lib/auth";
import { PaymentReverse } from "@/components/payment-reverse";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { formatDate } from "@/lib/utils";
import {
  TIER_BLURBS,
  TIER_LABELS,
  classificationWaived,
  formatUsd,
} from "@/lib/pricing";
import { checkoutState } from "@/lib/course-billing";
import { todayEastern } from "@/lib/pacing";
import {
  BillingPayments,
  type CheckoutItem,
  type CheckoutOption,
} from "@/components/billing-payments";
import { getStudentBilling } from "@/lib/student-billing";

export const metadata = { title: "Tuition & Billing" };

// NEXT_PUBLIC_* so the browser tokenizer can read the (public) Client ID; the
// SDK host follows the API base (sandbox portal vs prod portal).
const PAYARC_CLIENT_ID = process.env.NEXT_PUBLIC_PAYARC_CLIENT_ID ?? "";
const PAYARC_SDK_URL =
  process.env.NEXT_PUBLIC_PAYARC_SDK_URL ??
  "https://testportal.payarc.net/js/iframeprocess.js";
// Stopgap until PayArc certifies the checkout (processor certification): when set, the
// payment buttons are paused and a note links out to this form (an external giving
// platform's page). Remove the env var to restore PayArc.
// NOTE: payments made there do NOT reconcile into registration_payments.
const PAYMENT_FALLBACK_URL = process.env.NEXT_PUBLIC_PAYMENT_FALLBACK_URL ?? "";

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{
    paid?: string;
    pending?: string;
    error?: string;
    mc?: string;
  }>;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const isAdmin = profile.role === "admin";
  const { paid, pending, error, mc } = await searchParams;
  const supabase = await createClient();
  const { data: payments } = await supabase
    .from("registration_payments")
    .select("*")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  const rows = payments ?? [];
  // Admins' SELECT sees EVERYONE's rows, so the "have I paid" checks scope to
  // the signed-in user explicitly.
  const mine = rows.filter((p) => p.student_id === profile.id);
  const embeddedAvailable = PAYARC_CLIENT_ID.length > 0;

  const billing = await getStudentBilling(supabase, profile.id);
  const waived = classificationWaived(billing.classification);

  // Courses this student is enrolled in (not dropped) that bill online.
  // Read with the service role: upcoming courses are 'draft' until they start,
  // and RLS hides draft courses from enrolled students, so the join would come
  // back null exactly in the pay-before-start case. Server-side only, strictly
  // this user's own ACTIVE enrollments, and only title, billing switch and start date are read.
  const svc = serviceConfigured() ? createServiceClient() : null;
  const { data: enrollments } = svc
    ? await svc
        .from("enrollments")
        .select("course_id, tier, courses(title, billing_enabled, starts_on, deleted_at)")
        .eq("student_id", profile.id)
        .eq("status", "active")
    : { data: [] };

  const courseIds = Array.from(
    new Set([
      ...rows.map((p) => p.course_id).filter((id): id is string => Boolean(id)),
    ])
  );
  const { data: courseTitles } = courseIds.length && svc
    ? await svc.from("courses").select("id, title").in("id", courseIds)
    : { data: [] as { id: string; title: string }[] };
  const titleById = new Map((courseTitles ?? []).map((c) => [c.id, c.title]));

  // Only active enrollments in courses with online billing switched on are listed.
  const billable = (enrollments ?? []).filter(
    (e) => e.courses?.billing_enabled && !e.courses.deleted_at
  );
  const today = todayEastern();
  const courses: CheckoutItem[] = billable.map((e) => {
    const forCourse = mine.filter(
      (p) =>
        p.kind === "course" &&
        p.course_id === e.course_id &&
        (p.status === "paid" || p.status === "pending")
    );
    const state = checkoutState({
      rows: forCourse,
      enrollmentTier: e.tier,
      startsOn: e.courses?.starts_on ?? null,
      today,
    });
    const options: CheckoutOption[] = state.options.map((c) => {
      const tierLabel = TIER_LABELS[c.tier];
      const first = c.plan === "instalment" && c.instalmentNo === 1;
      return {
        tier: c.tier,
        plan: c.plan,
        label:
          c.plan === "full"
            ? `${tierLabel}, in full`
            : `${tierLabel}, installment ${c.instalmentNo}`,
        amountLabel: formatUsd(c.amountCents),
        note:
          c.plan === "full"
            ? `Opens every lesson. ${TIER_BLURBS[c.tier]}`
            : `${first ? "Starts a payment plan. " : ""}Unlocks lessons 1-${c.lessonsThrough}. ${
                first ? TIER_BLURBS[c.tier] : "Pay it early if you like; same amount, no discount."
              }`,
      };
    });
    const progress = state.locked?.plan === "instalment"
      ? `${state.paidInstalments} payment${state.paidInstalments === 1 ? "" : "s"} made (${TIER_LABELS[state.locked.tier]})`
      : undefined;
    return {
      courseId: e.course_id,
      title: e.courses?.title ?? "Course",
      detail: state.locked
        ? `${TIER_LABELS[state.locked.tier]}, ${state.locked.plan === "full" ? "paid in full" : "paid in installments"}. Non-refundable.`
        : state.allPaid
          ? "Paid in full. Non-refundable."
          : state.liveNotOpen
            ? "Recorded is open now. Live opens in March 2027. Non-refundable."
            : "Choose Live or Recorded. Non-refundable.",
      paid: state.allPaid,
      progress,
      pending: forCourse.some((p) => p.status === "pending"),
      options,
      notice: state.liveNotOpen
        ? "Live opens in March 2027. Recorded is open now."
        : state.liveClosed
          ? "Joining this course Live has closed (two weeks before the midterm). Recorded is open."
          : undefined,
    };
  });

  const bannersSlot = (
    <>
      {error && (
        <p className="rounded-md bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {paid && (
        <p className="rounded-md bg-success/10 px-4 py-3 text-sm text-success">
          Payment received — thank you! It may take a moment to appear below.
        </p>
      )}
      {pending && (
        <p className="rounded-md bg-warning/10 px-4 py-3 text-sm text-warning-foreground">
          We&apos;re confirming your payment with the processor. This page will
          update once it settles.
        </p>
      )}
    </>
  );

  const historySlot = (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Item</TableHead>
          <TableHead>Amount</TableHead>
          <TableHead>Status</TableHead>
          {isAdmin && <TableHead className="text-right">Admin</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((p) => (
          <TableRow key={p.id}>
            <TableCell>{formatDate(p.created_at)}</TableCell>
            <TableCell>
              {p.kind === "registration"
                ? `Registration fee (retired)${p.period ? ` (${p.period})` : ""}`
                : p.kind === "course"
                  ? `Course fee — ${titleById.get(p.course_id ?? "") ?? "course"}${
                      p.plan === "full"
                        ? ` (${p.tier === "recorded" ? "Recorded" : "Live"}, paid in full)`
                        : p.plan === "instalment"
                          ? ` (${p.tier === "recorded" ? "Recorded" : "Live"}, installment ${p.instalment_no})`
                          : ""
                    }${p.funded_by === "scholarship" ? " (Seminary scholarship)" : ""}`
                  : `Tuition${p.plan_id ? ` — ${p.plan_id}` : ""} (legacy)`}
            </TableCell>
            <TableCell>{formatUsd(p.amount_cents)}</TableCell>
            <TableCell>
              <Badge
                variant={
                  p.status === "paid"
                    ? "success"
                    : p.status === "pending"
                      ? "warning"
                      : "destructive"
                }
              >
                {p.status}
              </Badge>
            </TableCell>
            {isAdmin && (
              <TableCell className="text-right">
                {p.status === "paid" &&
                p.payarc_charge_id &&
                !p.payarc_charge_id.startsWith("offline:") ? (
                  <PaymentReverse
                    paymentId={p.id}
                    amountLabel={formatUsd(p.amount_cents)}
                  />
                ) : null}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  return (
    <ManagedContent
      slug="billing"
      path="/billing"
      edit={mc === "edit"}
      subtree={billingCopy({
        bannersSlot,
        showNotConfigured: !embeddedAvailable && !PAYMENT_FALLBACK_URL,
        paymentsSlot: waived ? (
          <p className="rounded-md border border-border bg-muted/40 p-4 text-sm">
            Your tuition is <strong>waived</strong> &mdash;
            there&rsquo;s nothing to pay.
          </p>
        ) : (
          <BillingPayments
            clientId={PAYARC_CLIENT_ID}
            sdkUrl={PAYARC_SDK_URL}
            fallbackUrl={PAYMENT_FALLBACK_URL}
            courses={courses}
          />
        ),
        showElection: false,
        showSubscriptions: false,
        showHistory: rows.length > 0,
        historySlot,
      })}
    />
  );
}
