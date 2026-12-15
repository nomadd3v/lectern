/**
 * Rolling-start pacing (ADR-021). Pure: no I/O, no clock reads except through the
 * `today` argument, so everything here is unit-testable.
 *
 * A student's enrollment may carry `start_on` (any calendar date, Eastern) and
 * `pace`. Lesson k (0-based, in course order, published and not deleted) unlocks
 * on `start_on + 7 * floor(k / perWeek)` days: lesson 1 on day 0, lesson 2 one
 * week later (standard), or lessons 1-2 on day 0 and 3-4 a week later (intensive).
 * `start_on` null means unpaced: everything published is visible, as before.
 * `pace` null with a start date means standard.
 *
 * All dates are YYYY-MM-DD strings in America/New_York.
 */

export type Pace = "standard" | "intensive";

export type PacingEnrollment = {
  start_on: string | null;
  pace: string | null;
};

const DAY_MS = 86_400_000;

/** Today's date in Anytown time, as YYYY-MM-DD. */
export function todayEastern(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** ISO date plus n days (UTC arithmetic on a date-only value, so DST-proof). */
export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export function perWeek(pace: string | null | undefined): 1 | 2 {
  return pace === "intensive" ? 2 : 1;
}

export function paceLabel(pace: string | null | undefined): string {
  return pace === "intensive" ? "two lessons a week" : "one lesson a week";
}

/** A student is paced when their enrollment has a start date. */
export function isPaced(e: PacingEnrollment | null | undefined): e is PacingEnrollment & { start_on: string } {
  return Boolean(e?.start_on);
}

/** Unlock date of lesson k (0-based). Null when the enrollment is unpaced. */
export function unlockDate(e: PacingEnrollment | null | undefined, k: number): string | null {
  if (!isPaced(e)) return null;
  return addDays(e.start_on, 7 * Math.floor(k / perWeek(e.pace)));
}

export type LessonAccess = { unlocksOn: string | null; locked: boolean };

/**
 * Access for every lesson, in course order. `lessonIds` must be the published,
 * non-deleted lessons in sort order (the same list the student sees).
 */
export function lessonAccess(
  e: PacingEnrollment | null | undefined,
  lessonIds: string[],
  today: string
): Map<string, LessonAccess> {
  const out = new Map<string, LessonAccess>();
  lessonIds.forEach((id, k) => {
    const unlocksOn = unlockDate(e, k);
    out.set(id, { unlocksOn, locked: unlocksOn !== null && unlocksOn > today });
  });
  return out;
}

/**
 * Projected finish: the day the last lesson unlocks plus 7 days (the week the
 * student then has to work through it). Standard pace over 16 lessons from day 0
 * is day 112 = 16 weeks. Null when unpaced or the course has no lessons.
 */
export function projectedFinish(
  e: PacingEnrollment | null | undefined,
  lessonCount: number
): string | null {
  if (lessonCount <= 0) return null;
  const last = unlockDate(e, lessonCount - 1);
  return last ? addDays(last, 7) : null;
}

/** "Tue, Dec 1" for a YYYY-MM-DD value. */
export function formatPacingDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** One-line summary for the student course page and roster. */
export function pacingSummary(e: PacingEnrollment, lessonCount: number, today: string): string | null {
  if (!isPaced(e)) return null;
  const finish = projectedFinish(e, lessonCount);
  return [
    `${e.start_on > today ? "You start" : "You started"} ${formatPacingDate(e.start_on)}`,
    paceLabel(e.pace),
    finish ? `finishes around ${formatPacingDate(finish)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
