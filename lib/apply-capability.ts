import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Apply-continue capability (ADR-024). A short-lived, httpOnly, HMAC-signed
 * token that lets the browser that just ran the quick form keep editing and
 * submit ONE draft application, with no Supabase session.
 *
 * Opaque on purpose: a token for a brand-new account and a "decoy" token for an
 * email that already has an account have identical shape and size (the decoy
 * points at a random uuid that matches no row), so the visitor, who can read
 * their own cookie, learns nothing about whether the email is registered.
 * Everything the token carries was typed by the visitor in the same request.
 *
 * The signature only proves "this server minted it". Every write ALSO
 * re-checks the database (draft, same tenant, account email still
 * unconfirmed), see lib/actions/applications.ts.
 */

export const CAPABILITY_COOKIE = "ign_apply_cap";
/** Two hours: long enough to fill the form, short enough that a typo'd or abused email is not open for long. */
export const CAPABILITY_TTL_SECONDS = 2 * 60 * 60;

export type CapabilityPayload = {
  /** application id (or a random uuid for a decoy) */
  a: string;
  /** tenant id */
  t: string;
  /** expiry, unix seconds */
  x: number;
  /** quick-form values typed by this visitor, used only to prefill */
  f: string;
  l: string;
  e: string;
  p: string;
};

function secret(): string {
  const s = process.env.APPLY_CAPABILITY_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("no capability signing secret configured");
  return `lectern-apply-capability:v1:${s}`;
}

function mac(body: string): string {
  return createHmac("sha256", secret()).update(body).digest("base64url");
}

export function signCapability(
  p: Omit<CapabilityPayload, "x">,
  nowMs: number = Date.now()
): string {
  const full: CapabilityPayload = { ...p, x: Math.floor(nowMs / 1000) + CAPABILITY_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(full)).toString("base64url");
  return `${body}.${mac(body)}`;
}

export type CapabilityCheck =
  | { ok: true; payload: CapabilityPayload }
  | { ok: false; reason: "missing" | "invalid" | "expired" };

export function verifyCapability(
  token: string | undefined | null,
  nowMs: number = Date.now()
): CapabilityCheck {
  if (!token) return { ok: false, reason: "missing" };
  const dot = token.indexOf(".");
  if (dot < 1 || token.length > 2048) return { ok: false, reason: "invalid" };
  const body = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const want = Buffer.from(mac(body));
  if (given.length !== want.length || !timingSafeEqual(given, want)) return { ok: false, reason: "invalid" };
  let payload: CapabilityPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (typeof payload?.a !== "string" || typeof payload.t !== "string" || typeof payload.x !== "number") {
    return { ok: false, reason: "invalid" };
  }
  if (payload.x * 1000 <= nowMs) return { ok: false, reason: "expired" };
  return { ok: true, payload };
}

export const CAPABILITY_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/apply",
  maxAge: CAPABILITY_TTL_SECONDS,
};
