/**
 * Grade math shared by the gradebook, student grade pages, transcripts,
 * certificates, and the dashboard. PURE — no I/O, no React, no Supabase — so
 * every surface computes the identical number. Never re-derive a grade in a
 * component; call these.
 *
 * Two modes, chosen per course (ADR-017):
 *   • No grade categories defined → flat unweighted average of graded items'
 *     percentages. This is the v1 rule (docs/business-rules/lms-rules.md #17)
 *     and it is preserved EXACTLY: courseGrade(items, []) === courseAverage(items).
 *   • Categories defined → weighted sum of category scores, renormalized over
 *     the categories that actually have a graded item (see courseGrade).
 * Quizzes always count by best attempt, in both modes.
 */

export type GradedItemKind = "assignment" | "quiz" | "manual";

export type GradedItem = {
  id: string;
  kind: GradedItemKind;
  title: string;
  /** null = not yet graded / not attempted */
  pct: number | null;
  detail: string;
  /** Grade category this item belongs to, if any (ADR-017). */
  categoryId?: string | null;
};

/** A course's weighted grade category. `weight` is percentage POINTS (10 = 10%). */
export type GradeCategory = {
  id: string;
  name: string;
  weight: number;
  sortOrder: number;
};

export function bestQuizPct(
  attempts: { score: number; total: number }[]
): number | null {
  if (attempts.length === 0) return null;
  return Math.max(...attempts.map((a) => (a.total > 0 ? a.score / a.total : 0)));
}

/**
 * v1 rule, still the whole story for courses with no categories: simple
 * average of the graded items' percentages. Ungraded items are ignored, not
 * counted as zero — a mid-term grade reflects work done so far.
 */
export function courseAverage(items: GradedItem[]): number | null {
  const graded = items.filter((i) => i.pct != null);
  if (graded.length === 0) return null;
  return graded.reduce((sum, i) => sum + (i.pct ?? 0), 0) / graded.length;
}

/** Synthetic bucket id for items that belong to no category. */
export const UNCATEGORIZED_ID = "__uncategorized__";

export type CategoryResult = {
  id: string;
  name: string;
  /** Percentage points as configured (10 = 10%). 0 for the uncategorized bucket. */
  weight: number;
  items: GradedItem[];
  /** Average of this category's graded items, or null if none are graded. */
  pct: number | null;
  /**
   * Weight actually applied to the course grade after renormalization, as a
   * fraction of 1. null when the category contributes nothing (no graded
   * items, zero weight, or the uncategorized bucket).
   */
  effectiveWeight: number | null;
};

/**
 * Group items into their categories and score each one.
 *
 * A category's score is the average of its member items' percentages — the
 * same "average of graded items" rule as the flat mode, just scoped. Items
 * whose category was soft-deleted (or was never set) collect in a trailing
 * UNCATEGORIZED_ID bucket with weight 0; it is rendered so the omission is
 * visible, but it never contributes to the course grade. Always call this
 * with the course's live categories; pass [] and you get one uncategorized
 * bucket holding everything.
 */
export function categoryResults(
  items: GradedItem[],
  categories: GradeCategory[]
): CategoryResult[] {
  const live = new Set(categories.map((c) => c.id));
  const byCategory = new Map<string, GradedItem[]>();
  for (const item of items) {
    const key =
      item.categoryId && live.has(item.categoryId)
        ? item.categoryId
        : UNCATEGORIZED_ID;
    const list = byCategory.get(key) ?? [];
    list.push(item);
    byCategory.set(key, list);
  }

  const ordered = [...categories].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
  );

  const results: CategoryResult[] = ordered.map((c) => {
    const member = byCategory.get(c.id) ?? [];
    return {
      id: c.id,
      name: c.name,
      weight: c.weight,
      items: member,
      pct: courseAverage(member),
      effectiveWeight: null,
    };
  });

  const orphans = byCategory.get(UNCATEGORIZED_ID) ?? [];
  if (orphans.length > 0) {
    results.push({
      id: UNCATEGORIZED_ID,
      name: "Uncategorized",
      weight: 0,
      items: orphans,
      pct: courseAverage(orphans),
      effectiveWeight: null,
    });
  }

  // Renormalization: only categories that have BOTH a graded item and a
  // non-zero weight take part, and their weights are rescaled to sum to 1.
  // Without this, a course whose Final Exam (30%) has not happened yet would
  // report a course grade 30 points lower than the student has actually
  // earned. Renormalizing means "the grade so far, on the work graded so far".
  const counting = results.filter(
    (r) => r.id !== UNCATEGORIZED_ID && r.pct != null && r.weight > 0
  );
  const totalWeight = counting.reduce((s, r) => s + r.weight, 0);
  if (totalWeight > 0) {
    for (const r of counting) r.effectiveWeight = r.weight / totalWeight;
  }
  return results;
}

/**
 * The course grade a student has earned, in whichever mode the course uses.
 * THE single entry point — gradebook, /grades, transcripts, and certificates
 * all call this so they can never disagree.
 *
 * `categories` empty → identical to courseAverage() (backward compatibility:
 * every course that existed before ADR-017 keeps its exact previous grade).
 */
export function courseGrade(
  items: GradedItem[],
  categories: GradeCategory[]
): number | null {
  if (categories.length === 0) return courseAverage(items);
  const results = categoryResults(items, categories);
  const counting = results.filter((r) => r.effectiveWeight != null);
  if (counting.length === 0) return null;
  return counting.reduce(
    (sum, r) => sum + (r.pct ?? 0) * (r.effectiveWeight ?? 0),
    0
  );
}

/** True when a course's weights don't add to 100 — a UI warning, never an error. */
export function weightTotal(categories: GradeCategory[]): number {
  return categories.reduce((s, c) => s + c.weight, 0);
}

// ── Letter grades ───────────────────────────────────────────────────────────

/** An inclusive percentage-point floor and the letter earned at or above it. */
export type GradeBand = { minPct: number; letter: string };

/**
 * The seminary's original grade scale. The live scale is a database table
 * (lectern.grade_scale_bands, editable at /admin/grade-scale) seeded with
 * exactly this list; this constant is the last-resort fallback for the pure
 * code path and for a scale-less database. Do NOT hardcode cutoffs anywhere
 * else — read the scale with lib/grade-scale.ts.
 */
export const DEFAULT_GRADE_SCALE: GradeBand[] = [
  { minPct: 94, letter: "A" },
  { minPct: 90, letter: "A-" },
  { minPct: 87, letter: "B+" },
  { minPct: 84, letter: "B" },
  { minPct: 80, letter: "B-" },
  { minPct: 77, letter: "C+" },
  { minPct: 74, letter: "C" },
  { minPct: 70, letter: "C-" },
  { minPct: 0, letter: "F" },
];

/**
 * Letter for a 0..1 fraction. The percentage is rounded to a whole number
 * FIRST so the letter always agrees with the number rendered beside it by
 * fmtPct — an 89.6% shows "90%" and must therefore read A-, not B+.
 */
export function letterFor(
  fraction: number | null,
  scale: GradeBand[] = DEFAULT_GRADE_SCALE
): string | null {
  if (fraction == null || scale.length === 0) return null;
  const pct = Math.round(fraction * 100);
  const sorted = [...scale].sort((a, b) => b.minPct - a.minPct);
  return sorted.find((b) => pct >= b.minPct)?.letter ?? null;
}

export function fmtPct(fraction: number | null): string {
  if (fraction == null) return "—";
  return `${Math.round(fraction * 100)}%`;
}

/** "88% · B+" — the standard paired rendering of a grade. */
export function fmtGrade(
  fraction: number | null,
  scale: GradeBand[] = DEFAULT_GRADE_SCALE
): string {
  if (fraction == null) return "—";
  const letter = letterFor(fraction, scale);
  return letter ? `${fmtPct(fraction)} · ${letter}` : fmtPct(fraction);
}

// ── Pass gate (certificate per course on completing AND passing) ─────────────

export const DEFAULT_PASS_THRESHOLD_PCT = 70;

export type RequiredItemStatus = {
  title: string;
  /** Assignment: a submission exists. Quiz: at least one attempt exists. */
  submitted: boolean;
};

export type PassStatus = {
  passing: boolean;
  /** Plain-language reasons a student is not yet passing; empty when passing. */
  reasons: string[];
};

/**
 * Pass = course grade at or above the course's threshold (percentage POINTS,
 * 70 = 70%) AND every item flagged required-for-completion (final paper, final
 * test) submitted. `grade` is the 0..1 fraction from courseGrade(); null (no
 * graded work yet) never passes. Pure: setCourseCompletion and the roster
 * call this so the button and the server agree.
 */
export function passStatus(
  grade: number | null,
  thresholdPct: number,
  required: RequiredItemStatus[]
): PassStatus {
  const reasons: string[] = [];
  if (grade == null) {
    reasons.push("no graded work yet");
  } else if (grade * 100 + 1e-9 < thresholdPct) {
    reasons.push(`grade ${fmtPct(grade)} < ${thresholdPct}%`);
  }
  const missing = required.filter((r) => !r.submitted).map((r) => r.title);
  if (missing.length > 0) reasons.push(`missing: ${missing.join(", ")}`);
  return { passing: reasons.length === 0, reasons };
}
