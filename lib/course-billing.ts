/**
 * What a student can pay next for one course. Pure; shared by the checkout action
 * (lib/actions/payments.ts) and the billing page so the price shown is the price charged.
 */

import {
  isPlan,
  isTier,
  liveJoinAllowed,
  liveOpen,
  liveWeeksReleased,
  nextCharge,
  type ChargePlan,
  type Plan,
  type Tier,
} from "@/lib/pricing";

export type BillingRow = {
  status: string;
  tier: string | null;
  plan: string | null;
  instalment_no: number | null;
  lessons_through: number | null;
};

/**
 * The released-weeks basis for the installment schedule. A Live joiner's schedule is fixed
 * by the week they JOINED: it is read back from their first installment (which covers the
 * released weeks plus one four-week block), so it does not shift as the weeks go by. With
 * no installment 1 yet, it is today's released weeks (null when the course has no start
 * date). Recorded is never prorated. `joinClosed` is true for a first Live payment after
 * week 6.
 */
export function scheduleBasis(args: {
  tier: Tier;
  rows: readonly BillingRow[];
  startsOn: string | null;
  today: string;
}): { releasedWeeks: number | null; joinClosed: boolean } {
  if (args.tier !== "live") return { releasedWeeks: null, joinClosed: false };
  const first = args.rows.find((r) => r.instalment_no === 1);
  if (first) {
    const lt = first.lessons_through ?? 0;
    return { releasedWeeks: lt > 4 ? lt - 4 : 0, joinClosed: false };
  }
  const released = liveWeeksReleased(args.startsOn, args.today);
  return { releasedWeeks: released, joinClosed: args.rows.length === 0 && !liveJoinAllowed(released) };
}

export type CourseCheckout = {
  /** Everything for this course is paid (in full, legacy, or all installments). */
  allPaid: boolean;
  /** The tier and plan already started (locked), if any. */
  locked: { tier: Tier; plan: Plan } | null;
  /** What the student can pay now: one entry when locked, up to four when choosing. */
  options: ChargePlan[];
  /** Live is not offered because the join window has closed. */
  liveClosed: boolean;
  /** Live is not offered yet: it opens with the March 2027 semester (LIVE_OPENS_AT). */
  liveNotOpen: boolean;
  paidInstalments: number;
};

export function checkoutState(args: {
  /** The student's paid or pending course rows for this course (not failed or deleted). */
  rows: readonly BillingRow[];
  enrollmentTier: string | null;
  startsOn: string | null;
  today: string;
}): CourseCheckout {
  const paid = args.rows.filter((r) => r.status === "paid");
  const paidNos = paid.map((r) => r.instalment_no).filter((n): n is number => n != null);
  const empty = { options: [], liveClosed: false, liveNotOpen: false, paidInstalments: paidNos.length };
  if (paid.some((r) => r.plan === "full" || r.plan === null)) {
    return { ...empty, allPaid: true, locked: null };
  }
  const startedTier = args.rows.find((r) => isTier(r.tier))?.tier ?? (paid.length ? args.enrollmentTier : null);
  const startedPlan = args.rows.find((r) => isPlan(r.plan))?.plan ?? null;
  if (isTier(startedTier) && isPlan(startedPlan)) {
    const basis = scheduleBasis({ tier: startedTier, rows: args.rows, startsOn: args.startsOn, today: args.today });
    const next = nextCharge({ tier: startedTier, plan: startedPlan, releasedWeeks: basis.releasedWeeks, paidNos });
    return {
      allPaid: next === null,
      locked: { tier: startedTier, plan: startedPlan },
      options: next ? [next] : [],
      liveClosed: false,
      liveNotOpen: false,
      paidInstalments: paidNos.length,
    };
  }
  const options: ChargePlan[] = [];
  let liveClosed = false;
  // Not locked to a tier yet, so a Live purchase would be a NEW one: gate it until Live opens.
  const liveNotOpen = !liveOpen(args.today);
  for (const tier of ["live", "recorded"] as const) {
    if (tier === "live" && liveNotOpen) continue;
    const basis = scheduleBasis({ tier, rows: args.rows, startsOn: args.startsOn, today: args.today });
    if (basis.joinClosed) {
      liveClosed = true;
      continue;
    }
    for (const plan of ["full", "instalment"] as const) {
      const c = nextCharge({ tier, plan, releasedWeeks: basis.releasedWeeks, paidNos: [] });
      if (c) options.push(c);
    }
  }
  return { allPaid: false, locked: null, options, liveClosed, liveNotOpen, paidInstalments: 0 };
}
