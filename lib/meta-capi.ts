// Library module: meta capi.
import "server-only";
import { after } from "next/server";
import { cookies, headers } from "next/headers";
import {
  META_GRAPH_VERSION,
  buildMetaPayload,
  clientIp,
  type MetaEventInput,
  type MetaRequestContext,
} from "@/lib/meta-capi-payload";

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

const TIMEOUT_MS = 3000;

/** Request context, or {} when called outside a request (headers()/cookies() throw). */
async function readContext(): Promise<MetaRequestContext> {
  try {
    const h = await headers();
    const c = await cookies();
    return {
      ip: clientIp(h.get("x-forwarded-for"), h.get("x-real-ip")),
      userAgent: h.get("user-agent"),
      fbp: c.get("_fbp")?.value ?? null,
      fbc: c.get("_fbc")?.value ?? null,
    };
  } catch {
    return {};
  }
}

async function post(pixelId: string, token: string, body: Record<string, unknown>): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/${pixelId}/events?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      }
    );
    if (!res.ok) {
      // Body is Meta's error JSON; it never echoes the token.
      console.error("[meta-capi] non-2xx", res.status, (await res.text()).slice(0, 300));
    }
  } catch (err) {
    console.error("[meta-capi] send failed:", err instanceof Error ? err.name : "error");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Send one server-side conversion to Meta. Call from a server action (or route
 * handler): request headers/cookies are read here, synchronously with respect to
 * the action, and the network call is deferred with after() so it can never delay
 * or break the user's action. No-op unless both env vars are set. Never throws.
 */
export async function sendMetaEvent(ev: MetaEventInput): Promise<void> {
  try {
    const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
    const token = process.env.META_CAPI_ACCESS_TOKEN;
    if (!pixelId || !token) return;
    const ctx = await readContext();
    const body = buildMetaPayload(
      ev,
      ctx,
      Math.floor(Date.now() / 1000),
      process.env.META_CAPI_TEST_CODE || null
    );
    after(() => post(pixelId, token, body));
  } catch (err) {
    console.error("[meta-capi] setup failed:", err instanceof Error ? err.name : "error");
  }
}
