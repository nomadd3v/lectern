/**
 * Pure timing for the same-day "finish your application" reminder.
 * A quick-start lead that is still a draft gets ONE reminder, no sooner than
 * REMINDER_DELAY_HOURS after it was created and never after REMINDER_WINDOW_HOURS (so turning
 * this on never mails old drafts; the weekly drip covers those). Mail only goes out between
 * SEND_FROM_HOUR and SEND_UNTIL_HOUR Eastern, so an evening quick start hears from us the
 * next morning, not at midnight.
 */
const HOUR_MS = 3_600_000;
export const REMINDER_DELAY_HOURS = 3;
export const REMINDER_WINDOW_HOURS = 24;
export const SEND_FROM_HOUR = 8; // 8:00 ET
export const SEND_UNTIL_HOUR = 21; // up to 20:59 ET
export const FINISH_REMINDER_STEP = 0 as const;

export function easternHour(now: Date): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now);
  return Number(h);
}

export function inSendingHours(now: Date): boolean {
  const h = easternHour(now);
  return h >= SEND_FROM_HOUR && h < SEND_UNTIL_HOUR;
}

export function reminderDue(createdAt: Date, now: Date): boolean {
  const age = now.getTime() - createdAt.getTime();
  return age >= REMINDER_DELAY_HOURS * HOUR_MS && age <= REMINDER_WINDOW_HOURS * HOUR_MS && inSendingHours(now);
}

/** Oldest created_at still inside the window. */
export function oldestReminderLead(now: Date): Date {
  return new Date(now.getTime() - REMINDER_WINDOW_HOURS * HOUR_MS);
}
