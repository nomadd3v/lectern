// Route handler for `/go/[slug]`.
import { NextResponse, type NextRequest } from "next/server";
import {
  SOURCE_COOKIE,
  SOURCE_COOKIE_MAX_AGE,
  buildSourceValue,
  parseVariant,
  trackedLinkTarget,
} from "@/lib/tracked-links";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/** Params preserved on the redirect: click ids and UTM tags only. */
const FORWARD_PARAM_RE = /^(fbclid|gclid|utm_[a-z_]{1,30})$/;

/** Never cache — every visit has to reach the server to be counted. */
export const dynamic = "force-dynamic";

/**
 * Countable entry point (ADR-018): record the visit, remember where the visitor
 * came from, then bounce to the real page. Visitors here are anonymous, so the
 * write goes through the security-definer `record_link_hit` RPC rather than a
 * table INSERT.
 *
 * Attribution (ADR-018 addendum): an optional `?v=<variant>` names the ad
 * creative. A first-touch cookie `ign_src` ("<slug>" or "<slug>:<variant>") is
 * set only if absent, so the application form can later credit the FIRST
 * channel that brought the person in, not the last link they happened to click.
 *
 * Recording must never cost someone the page they were promised — if the RPC
 * fails we swallow it and redirect anyway. A lost analytics row is a rounding
 * error; a QR that dead-ends at an open house is not.
 *
 * The destination comes only from the TRACKED_LINKS map, never the URL.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await params;
  const target = trackedLinkTarget(slug);
  // Unknown slug (a mistyped printed/QR link): send them to the landing page
  // rather than a bare "Not found" -- the person still deserves a page.
  if (!target) return NextResponse.redirect(new URL("/", request.url), 302);

  const variant = parseVariant(request.nextUrl.searchParams.get("v"));

  try {
    // Over the cap: still redirect, just don't count the hit (keeps ad stats honest).
    if (!(await rateLimit(`go:ip:${clientIp(request.headers)}`, { limit: 60, windowSeconds: 60 }))) {
      throw new Error("rate limited");
    }
    const supabase = await createClient();
    const { error } = await supabase.rpc("record_link_hit", {
      p_slug: slug,
      p_referrer: request.headers.get("referer") ?? undefined,
      p_user_agent: request.headers.get("user-agent") ?? undefined,
      p_variant: variant ?? undefined,
    });
    if (error) {
      console.error("record_link_hit failed", { slug, message: error.message });
    }
  } catch (err) {
    console.error("record_link_hit threw", { slug, err });
  }

  // Relative Location (valid per RFC 9110): no dependence on the host the
  // platform reports for request.url behind proxies/custom domains.
  // Carry the ad click id and campaign params through the hop: the Meta Pixel on
  // the destination turns ?fbclid= into the _fbc cookie, which CAPI needs to
  // attribute server events to the ad click. (The destinations are fixed paths.)
  const forward = new URLSearchParams();
  for (const [key, value] of request.nextUrl.searchParams) {
    if (FORWARD_PARAM_RE.test(key) && value.length <= 512) forward.append(key, value);
  }
  const qs = forward.toString();
  const response = new NextResponse(null, {
    status: 307,
    headers: { location: qs ? `${target}${target.includes("?") ? "&" : "?"}${qs}` : target },
  });
  if (!request.cookies.has(SOURCE_COOKIE)) {
    response.cookies.set(SOURCE_COOKIE, buildSourceValue(slug, variant), {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SOURCE_COOKIE_MAX_AGE,
    });
  }
  return response;
}
