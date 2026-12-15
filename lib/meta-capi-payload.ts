/**
 * Pure helpers for the Meta Conversions API (no I/O, no server-only import, so
 * they are unit-testable and the event-id shape check can be shared with the
 * browser). The sender lives in lib/meta-capi.ts.
 */
import { createHash } from "node:crypto";

export const META_GRAPH_VERSION = "v21.0";

/** Browser-side Lead event ids look like `lead-<application uuid>`. */
const LEAD_EID_RE = /^lead-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function leadEventId(applicationId: string): string {
  return `lead-${applicationId}`;
}

/**
 * Deterministic per email, so a resent magic link inside Meta's 48h dedup window
 * counts once. Hash only: no raw email in the id.
 */
export function startEventId(email: string): string {
  return `start-${sha256Normalized(email).slice(0, 32)}`;
}

/** Request-info submission. Random per submission (the form has no stable id). */
export function contactEventId(requestUuid: string): string {
  return `info-${requestUuid}`;
}

export function purchaseEventId(paymentId: string): string {
  return `purchase-${paymentId}`;
}

/** Accepts only a well-formed lead event id (it arrives via a URL, so it is untrusted). */
export function parseLeadEventId(raw: string | null | undefined): string | null {
  return raw != null && LEAD_EID_RE.test(raw) ? raw : null;
}

/** Meta wants lowercase hex SHA-256 of the trimmed, lowercased value. */
export function sha256Normalized(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export type MetaEventInput = {
  eventName: "Lead" | "Purchase" | "ApplicationStarted" | "Contact";
  eventId: string;
  eventSourceUrl: string;
  email?: string | null;
  externalId?: string | null;
  /** Major units (dollars), not cents. */
  value?: number;
  currency?: string;
};

export type MetaRequestContext = {
  ip?: string | null;
  userAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
};

/** First hop of x-forwarded-for, else x-real-ip. */
export function clientIp(forwardedFor: string | null, realIp: string | null): string | null {
  const first = forwardedFor?.split(",")[0]?.trim();
  return first || realIp?.trim() || null;
}

export function buildMetaPayload(
  ev: MetaEventInput,
  ctx: MetaRequestContext,
  nowSeconds: number,
  testCode?: string | null
): Record<string, unknown> {
  const userData: Record<string, unknown> = {};
  if (ctx.ip) userData.client_ip_address = ctx.ip;
  if (ctx.userAgent) userData.client_user_agent = ctx.userAgent;
  if (ctx.fbp) userData.fbp = ctx.fbp;
  if (ctx.fbc) userData.fbc = ctx.fbc;
  if (ev.email) userData.em = [sha256Normalized(ev.email)];
  if (ev.externalId) userData.external_id = [sha256Normalized(ev.externalId)];

  const event: Record<string, unknown> = {
    event_name: ev.eventName,
    event_time: nowSeconds,
    event_id: ev.eventId,
    event_source_url: ev.eventSourceUrl,
    action_source: "website",
    user_data: userData,
  };
  if (ev.value != null) {
    event.custom_data = { value: ev.value, currency: ev.currency ?? "USD" };
  }
  return { data: [event], ...(testCode ? { test_event_code: testCode } : {}) };
}
