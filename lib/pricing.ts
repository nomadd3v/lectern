/**
 * Example Seminary price sheet — single source of truth; edit figures here.
 * Amounts are in CENTS (PayArc charges in cents). Pure: no I/O.
 *
 * Model (owner decisions, 2026-12-08): every course is sold in one of two tiers.
 *   LIVE      in the room or on Zoom, same price, includes the recordings:
 *             $280 in full, or 4 installments of $75 ($300).
 *   RECORDED  watch the recordings on your own weekly pacing:
 *             $175 in full, or 4 installments of $50 ($200).
 * Each installment unlocks the next four weeks of lessons. There is no registration
 * fee, no audit tier and no annual or prepay plan. All fees are non-refundable,
 * including installments already paid. The installment premium is the administrator's
 * fee, stamped on each installment row (`admin_fee_cents`): $5 per installment on
 * either tier ($20 a course, owner decision 2026-12-08), 0 for pay-in-full. On Recorded
 * the other $5 of the installment premium stays with the seminary.
 *
 * Live opens late: Pastor Rivera needs time to prepare, so until
 * LIVE_OPENS_AT (2027-03-01, the March 2027 semester, Hermeneutics first) only Recorded
 * can be bought. See `liveOpen`. It gates NEW Live purchases only; a student who already
 * paid a Live row keeps their tier and installments.
 *
 * A Live course is 16 weeks. A student may join Live mid-course until two weeks
 * before the midterm (the midterm is week 8, so through the end of week 6 counted
 * from `courses.starts_on`); `instalmentSchedule` prorates what they owe.
 *
 * supabase/migrations/048 restates these amounts inside its insert guard;
 * lib/pricing.test.ts reads that file and fails if the two drift apart.
 */

export const CURRENCY = "USD";

export type Tier = "live" | "recorded";
export type Plan = "full" | "instalment";

export const TIERS: readonly Tier[] = ["live", "recorded"] as const;

export function isTier(v: unknown): v is Tier {
  return v === "live" || v === "recorded";
}

export function isPlan(v: unknown): v is Plan {
  return v === "full" || v === "instalment";
}

/** A course runs 16 weeks, one two-hour live class a week. */
export const COURSE_WEEKS = 16;
/** Each installment unlocks this many weeks of lessons. */
export const INSTALMENT_WEEKS = 4;
export const INSTALMENT_COUNT = COURSE_WEEKS / INSTALMENT_WEEKS;
/** A Live student may join through the end of this week (midterm is week 8, minus two). */
export const LIVE_JOIN_LAST_WEEK = 6;
/** Below this many released classes, a Live joiner is not prorated. */
export const PRORATION_MIN_RELEASED = 4;

export const TIER_LABELS: Record<Tier, string> = { live: "Live", recorded: "Recorded" };

export const TIER_BLURBS: Record<Tier, string> = {
  live: "In the room or on Zoom, same price. Includes every recording.",
  recorded: "Watch the recordings on your own schedule, one new lesson a week.",
};

export const PRICE_SHEET: Record<Tier, { fullCents: number; instalmentCents: number }> = {
  live: { fullCents: 28_000, instalmentCents: 7_500 },
  recorded: { fullCents: 17_500, instalmentCents: 5_000 },
};

export function fullCents(tier: Tier): number {
  return PRICE_SHEET[tier].fullCents;
}

export function instalmentCents(tier: Tier): number {
  return PRICE_SHEET[tier].instalmentCents;
}

/** What the four-instalment plan adds up to: $300 Live, $200 Recorded. */
export function instalmentTotalCents(tier: Tier): number {
  return PRICE_SHEET[tier].instalmentCents * INSTALMENT_COUNT;
}

/** The administrator's fee per week covered on the installment plan (both tiers). */
export const ADMIN_FEE_PER_WEEK_CENTS = 125;

/** The administrator's fee on one standard installment: 500 on either tier. */
export function adminFeePerInstalmentCents(tier: Tier): number {
  void tier;
  return ADMIN_FEE_PER_WEEK_CENTS * INSTALMENT_WEEKS;
}

/** Per-week price when joining mid-course (Live: 1750 in full, 1875 on installments). */
export function perWeekCents(tier: Tier, plan: Plan): number {
  return (plan === "full" ? PRICE_SHEET[tier].fullCents : instalmentTotalCents(tier)) / COURSE_WEEKS;
}

export type ScheduledInstalment = {
  instalmentNo: number;
  amountCents: number;
  /** Cumulative lessons unlocked once this installment is paid. */
  lessonsThrough: number;
  /** The administrator's fee inside this installment. */
  adminFeeCents: number;
};

function row(tier: Tier, instalmentNo: number, weeks: number, lessonsThrough: number, amountCents: number): ScheduledInstalment {
  // Fee = a flat per-week amount for the weeks this payment covers.
  void tier;
  return { instalmentNo, amountCents, lessonsThrough, adminFeeCents: Math.round(ADMIN_FEE_PER_WEEK_CENTS * weeks) };
}

/**
 * The installment schedule for a student, in order.
 *
 * Standard (Recorded always; Live when fewer than 4 classes have been released, or the
 * course has no start date): four installments of the sheet amount, unlocking lessons
 * 1-4, 5-8, 9-12 and 13-16. Lessons already released unlock at once and the rest of
 * block 1 opens as released.
 *
 * Live mid-course joiner with `releasedWeeks` >= 4: the FIRST payment covers every
 * whole week already released at the installment per-week price (1875 cents, no half
 * weeks) PLUS the next four-week block; later installments follow every four weeks and
 * the last one is prorated to the weeks left, so the total is still $300.
 * (Joiners paying in full simply pay $280: see `fullCents`.)
 */
export function instalmentSchedule(tier: Tier, releasedWeeks: number | null): ScheduledInstalment[] {
  const released = releasedWeeks == null ? 0 : Math.max(0, Math.floor(releasedWeeks));
  const out: ScheduledInstalment[] = [];
  if (tier === "recorded" || released < PRORATION_MIN_RELEASED) {
    for (let n = 1; n <= INSTALMENT_COUNT; n++) {
      out.push(row(tier, n, INSTALMENT_WEEKS, n * INSTALMENT_WEEKS, PRICE_SHEET[tier].instalmentCents));
    }
    return out;
  }
  const weekly = perWeekCents(tier, "instalment");
  let covered = 0;
  let n = 1;
  while (covered < COURSE_WEEKS) {
    const through = Math.min(covered === 0 ? released + INSTALMENT_WEEKS : covered + INSTALMENT_WEEKS, COURSE_WEEKS);
    const weeks = through - covered;
    out.push(row(tier, n, weeks, through, weeks * weekly));
    covered = through;
    n++;
  }
  return out;
}

const DAY_MS = 86_400_000;

/**
 * Classes released so far, counted from the course start date (YYYY-MM-DD, Eastern):
 * 0 before the start day, else floor(daysSinceStart / 7) + 1 (week 1 is days 0-6),
 * capped at 16. Null when the course has no start date.
 */
export function liveWeeksReleased(startsOn: string | null | undefined, today: string): number | null {
  if (!startsOn) return null;
  const days = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${startsOn}T00:00:00Z`)) / DAY_MS);
  if (Number.isNaN(days)) return null;
  if (days < 0) return 0;
  return Math.min(Math.floor(days / 7) + 1, COURSE_WEEKS);
}

/**
 * First day a student may buy Live (YYYY-MM-DD, Eastern). Override with the LIVE_OPENS_AT env
 * var (server-side) to open early or push back without a deploy of code; the default is the
 * March 2027 semester. Malformed values fall back to the default.
 */
export const LIVE_OPENS_AT_DEFAULT = "2027-03-01";

export function liveOpensAt(env: string | undefined = process.env.LIVE_OPENS_AT): string {
  const v = (env ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : LIVE_OPENS_AT_DEFAULT;
}

/** True once Live can be bought. `today` is a YYYY-MM-DD Eastern date (ISO strings sort). */
export function liveOpen(today: string, opensAt: string = liveOpensAt()): boolean {
  return today >= opensAt;
}

/** A Live student may join while released weeks <= 6; with no start date there is no cut-off. */
export function liveJoinAllowed(releasedWeeks: number | null): boolean {
  return releasedWeeks == null || releasedWeeks <= LIVE_JOIN_LAST_WEEK;
}

export type ChargePlan = {
  tier: Tier;
  plan: Plan;
  amountCents: number;
  instalmentNo: number | null;
  lessonsThrough: number;
  adminFeeCents: number;
};

/**
 * What the next charge is, derived from the sheet, never from the request.
 * `paidInstalments` is how many installments of this course are already paid (any
 * numbers) and `paidNos` which ones; the next payable is the first schedule entry
 * whose number is not yet paid. Returns null when every installment is paid.
 */
export function nextCharge(args: {
  tier: Tier;
  plan: Plan;
  releasedWeeks: number | null;
  paidNos: readonly number[];
}): ChargePlan | null {
  const { tier, plan } = args;
  if (plan === "full") {
    return {
      tier,
      plan,
      amountCents: PRICE_SHEET[tier].fullCents,
      instalmentNo: null,
      lessonsThrough: COURSE_WEEKS,
      adminFeeCents: 0,
    };
  }
  const next = instalmentSchedule(tier, args.releasedWeeks).find((s) => !args.paidNos.includes(s.instalmentNo));
  if (!next) return null;
  return { tier, plan, ...next, instalmentNo: next.instalmentNo };
}

/**
 * The administrator's fee inside a payment: 0 for pay-in-full; for an installment, what was
 * charged over the pay-in-full share of the weeks it covers (never negative).
 */
export function adminFeeForCharge(tier: Tier, plan: Plan, amountCents: number, weeks: number): number {
  if (plan === "full") return 0;
  const w = Math.min(Math.max(weeks, 0), COURSE_WEEKS);
  void tier;
  return Math.min(amountCents, Math.round(ADMIN_FEE_PER_WEEK_CENTS * w));
}

export function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: CURRENCY,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

/** "$280 in full or 4 payments of $75" for a tier, for cards and copy. */
export function priceSummary(tier: Tier): string {
  const p = PRICE_SHEET[tier];
  return `${formatUsd(p.fullCents)} in full, or ${INSTALMENT_COUNT} payments of ${formatUsd(p.instalmentCents)}`;
}

/**
 * Academic-year key for a date (Aug 1 - Jul 31, UTC), e.g. "2026-27". RETIRED for new
 * rows (the registration fee is gone and course rows carry no period); kept only to label
 * and match legacy payment rows.
 */
export function academicYearKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const start = date.getUTCMonth() >= 7 ? y : y - 1; // month 7 = August
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/* Classification — who owes what (set by the office in student_billing). */

export type TuitionClassification =
  | "standard"
  | "audit"
  | "audit_member"
  | "leadership"
  | "waived";

export const TUITION_CLASSIFICATIONS: readonly {
  id: TuitionClassification;
  label: string;
  /** What an admin reads on the roster. */
  detail: string;
  /** Hidden from new selection; the value stays valid for existing rows. */
  retired?: boolean;
}[] = [
  { id: "standard", label: "Standard", detail: "Full fees." },
  {
    id: "audit",
    label: "Audit (retired)",
    detail: "Retired classification, kept for existing students — full fees.",
    retired: true,
  },
  {
    id: "audit_member",
    label: "Member — audit (retired)",
    detail: "Retired classification, kept for existing students — full fees (no discount).",
    retired: true,
  },
  {
    id: "leadership",
    label: "Leadership",
    detail: "Eldership — full fees (no discount).",
  },
  {
    id: "waived",
    label: "Waived",
    detail: "No course fees — nothing to pay.",
  },
] as const;

/**
 * Waived owes nothing at all. It is a price, not a payment, so nothing is recorded
 * against it. (A SCHOLARSHIP is the opposite: full tuition still owed, paid by Example —
 * see `funded_by` on registration_payments, migration 035.)
 */
export function classificationWaived(c: TuitionClassification): boolean {
  return c === "waived";
}
