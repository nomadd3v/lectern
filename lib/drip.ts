import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pure pieces of the weekly lead drip (ADR-023): scheduling and the unsubscribe
 * token. No I/O, so every rule is unit-tested (lib/drip.test.ts). The runner that
 * touches the database and sends mail is lib/drip-run.ts.
 */

export type LeadKind = "info_request" | "application";

export const DRIP_STEPS = [1, 2, 3] as const;
export type DripStep = (typeof DRIP_STEPS)[number];

const DAY_MS = 86_400_000;

/** Step n goes out n weeks after the lead was created: day 7, 14, 21. */
export const STEP_DELAY_DAYS: Record<DripStep, number> = { 1: 7, 2: 14, 3: 21 };

/**
 * A step is only sent inside [due, due + GRACE_DAYS]. The cron is daily, so the grace
 * absorbs a missed run or two; it also means that switching the drip on later can never
 * flush a backlog of old leads (a step that is long overdue is simply skipped).
 */
export const GRACE_DAYS = 3;

/** Safety cap on mail per cron run. */
export const MAX_SENDS_PER_RUN = 50;

/** Application statuses that end the drip. 'draft' (started, not finished) does not. */
export const FINISHED_APPLICATION_STATUSES = ["submitted", "accepted", "rejected"] as const;

export function dripEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.DRIP_ENABLED ?? "").trim().toLowerCase();
  return v === "1" || v === "true";
}

/**
 * DRIP_SINCE (ISO date) is the earliest lead creation time the drip may ever touch.
 * Required to run: it is what guarantees "no backfill". Null when unset or malformed.
 */
export function dripSince(env: Record<string, string | undefined> = process.env): Date | null {
  const raw = (env.DRIP_SINCE ?? "").trim();
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dueAt(createdAt: Date, step: DripStep): Date {
  return new Date(createdAt.getTime() + STEP_DELAY_DAYS[step] * DAY_MS);
}

/**
 * The step to send now for one lead, or null. Steps are 7 days apart and the window is
 * shorter, so at most one step is ever in its window. Already-sent steps are never repeated.
 */
export function stepToSend(opts: {
  createdAt: Date;
  now: Date;
  since: Date;
  sent: ReadonlySet<number>;
}): DripStep | null {
  const { createdAt, now, since, sent } = opts;
  if (createdAt.getTime() < since.getTime()) return null; // never backfill
  for (const step of DRIP_STEPS) {
    if (sent.has(step)) continue;
    const due = dueAt(createdAt, step).getTime();
    const end = due + GRACE_DAYS * DAY_MS;
    if (now.getTime() >= due && now.getTime() <= end) return step;
  }
  return null;
}

/** Oldest created_at worth loading: anything older has no step left in its window. */
export function oldestRelevantLead(now: Date, since: Date): Date {
  const horizon = new Date(now.getTime() - (STEP_DELAY_DAYS[3] + GRACE_DAYS) * DAY_MS);
  return horizon.getTime() > since.getTime() ? horizon : since;
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

// ── Unsubscribe token ────────────────────────────────────────────────────────
// `<info_request_id>.<hmac>`. The id is a random UUID and the HMAC proves we issued
// the link, so nobody can unsubscribe a stranger by guessing. No expiry: an
// unsubscribe link must keep working (CAN-SPAM asks for at least 30 days).

function mac(id: string, secret: string): string {
  return createHmac("sha256", secret).update(`drip-unsub:${id}`).digest("base64url");
}

// Token is over the lead id alone (UUIDs are unique across info_requests and applications).
export function signUnsubscribeToken(infoRequestId: string, secret: string): string {
  return `${infoRequestId}.${mac(infoRequestId, secret)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The info request id when the token is genuine, else null. */
export function verifyUnsubscribeToken(token: string | null | undefined, secret: string): string | null {
  if (!token || !secret) return null;
  const dot = token.indexOf(".");
  if (dot < 1) return null;
  const id = token.slice(0, dot);
  const given = token.slice(dot + 1);
  if (!UUID.test(id)) return null;
  const expected = mac(id, secret);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return id.toLowerCase();
}
