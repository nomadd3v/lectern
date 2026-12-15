// Library module: utils.
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Every date and time the app shows is in the school's zone (Eastern, same as SESSION_TZ). Without an
 * explicit zone, server components format in the server's zone (UTC on Vercel) — times read five hours
 * ahead and evening dates roll to tomorrow — and client components disagree with the server render,
 * which throws a React hydration error (#418).
 */
export const DISPLAY_TZ = "America/New_York";

/** Every time of day carries its zone so nobody has to guess. */
export const ET_SUFFIX = " ET";

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  // A bare DATE column ("2027-09-06") parses as UTC midnight, the previous evening in Eastern: anchor at midday.
  const at = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso;
  return new Date(at).toLocaleDateString("en-US", {
    timeZone: DISPLAY_TZ,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * For bare `YYYY-MM-DD` DATE columns (e.g. tuition_subscriptions.ends_at).
 * `new Date("2027-09-06")` is parsed as UTC midnight, so formatting it in any
 * timezone behind UTC renders the PREVIOUS day — anchor at midday instead.
 */
export function formatDateOnly(date: string | null | undefined): string {
  if (!date) return "—";
  return formatDate(`${date}T12:00:00Z`);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    timeZone: DISPLAY_TZ,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + ET_SUFFIX;
}

/** Clock time only ("6:09 PM"), in DISPLAY_TZ so server and client renders match. */
export function formatTime(d: Date | string): string {
  return new Date(d).toLocaleTimeString("en-US", { timeZone: DISPLAY_TZ, hour: "numeric", minute: "2-digit" }) + ET_SUFFIX;
}

/** Short date and time without the year ("Dec 10, 6:09 PM"), in DISPLAY_TZ. */
export function formatShortDateTime(d: Date | string): string {
  return new Date(d).toLocaleString("en-US", { timeZone: DISPLAY_TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + ET_SUFFIX;
}

export function percent(score: number, total: number): string {
  if (total <= 0) return "—";
  return `${Math.round((score / total) * 100)}%`;
}
