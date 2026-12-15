// Live-class session helpers (spike online-first-2026-11-05 items 1.3/1.4).
// Pure functions only, so they are safe in server and client components.

export const SESSION_TZ = "America/New_York";

/** Join window around a live class: opens 30 min before, closes 3 h after start. */
export const JOIN_OPENS_MS = 30 * 60 * 1000;
export const JOIN_CLOSES_MS = 3 * 60 * 60 * 1000;

export type SessionPhase = "upcoming" | "live" | "past";

export function sessionPhase(liveAt: string, now: Date = new Date()): SessionPhase {
  const t = new Date(liveAt).getTime();
  const n = now.getTime();
  if (n < t - JOIN_OPENS_MS) return "upcoming";
  if (n <= t + JOIN_CLOSES_MS) return "live";
  return "past";
}

const PARTS_OPTS: Intl.DateTimeFormatOptions = {
  timeZone: SESSION_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
};

/** Offset (ms) of America/New_York from UTC at the given instant (negative). */
function etOffsetMs(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", PARTS_OPTS).formatToParts(at);
  const get = (t: string): number => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second")
  );
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** "YYYY-MM-DDTHH:mm" entered as America/New_York wall time -> UTC ISO string, or null. */
export function etLocalToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // Two passes settle the offset across DST boundaries.
  let guess = wall - etOffsetMs(new Date(wall));
  guess = wall - etOffsetMs(new Date(guess));
  const out = new Date(guess);
  return Number.isNaN(out.getTime()) ? null : out.toISOString();
}

/** UTC ISO -> "YYYY-MM-DDTHH:mm" in America/New_York, for datetime-local inputs. */
export function isoToEtLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", PARTS_OPTS).formatToParts(d);
  const g = (t: string): string => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

/** "Mon, Nov 9, 6:00 PM ET" */
export function formatEt(iso: string): string {
  const s = new Date(iso).toLocaleString("en-US", {
    timeZone: SESSION_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${s} ET`;
}
