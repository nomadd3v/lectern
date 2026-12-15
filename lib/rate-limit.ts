import "server-only";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";

/** First hop of x-forwarded-for (Vercel overwrites it with the real client IP). */
export function clientIp(h: Pick<Headers, "get">): string {
  const xff = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (xff || h.get("x-real-ip") || "unknown").slice(0, 64);
}

export type RateSpec = { limit: number; windowSeconds: number };

/**
 * Fixed-window counter in lectern.rate_limits (migration 042), via the
 * service-role-only rate_limit_hit RPC. Returns true when the call is ALLOWED.
 * `failClosed`: refuse when the counter can't be reached (use for writes that
 * send email / create accounts); default is fail-open (analytics, redirects).
 */
export async function rateLimit(
  key: string,
  spec: RateSpec,
  opts: { failClosed?: boolean } = {}
): Promise<boolean> {
  const fallback = !opts.failClosed;
  if (!serviceConfigured()) return fallback;
  try {
    // rate_limit_hit is new in 042 and not in the generated types yet (regenerate after apply).
    const svc = createServiceClient() as unknown as {
      rpc: (fn: string, args: object) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
    };
    const { data, error } = await svc.rpc("rate_limit_hit", {
      p_key: key.slice(0, 200),
      p_limit: spec.limit,
      p_window_seconds: spec.windowSeconds,
    });
    if (error) {
      console.error("[rate-limit] rpc failed:", error.message);
      return fallback;
    }
    return data === true;
  } catch (err) {
    console.error("[rate-limit] threw:", err);
    return fallback;
  }
}
