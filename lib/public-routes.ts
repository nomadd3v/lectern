/**
 * The single list of signed-out routes. proxy.ts, sitemap.ts and robots.ts all
 * read from here, so adding a public page is ONE edit and the three cannot
 * drift apart — previously each was hand-maintained and a new page could be
 * reachable but unlisted, or listed but auth-gated.
 *
 * Edge-safe: plain data only (proxy.ts runs in the edge runtime).
 *
 * Two kinds of public route, and the distinction matters:
 *  - INDEXABLE_PAGES  — real pages a stranger should find in search.
 *  - PUBLIC_UTILITY_PREFIXES — reachable signed-out but not content: auth
 *    screens, redirectors, token hand-offs. Public, never indexed.
 */

export type IndexablePage = {
  path: string;
  changeFrequency: "yearly" | "monthly" | "weekly";
  priority: number;
};

export const INDEXABLE_PAGES: readonly IndexablePage[] = [
  { path: "/", changeFrequency: "monthly", priority: 0.5 },
  { path: "/apply", changeFrequency: "monthly", priority: 0.9 },
  { path: "/what-we-believe", changeFrequency: "yearly", priority: 0.6 },
  { path: "/program", changeFrequency: "monthly", priority: 0.8 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.2 },
];

/**
 * Marketing pages where analytics/ad tags may load (components/analytics.tsx).
 * Exactly the indexable public pages, matched by EXACT pathname: auth, billing,
 * the signed-in (app) group and every utility route are deliberately excluded.
 */
export const ANALYTICS_PATHS: readonly string[] = INDEXABLE_PAGES.map((p) => p.path);

export function isAnalyticsPath(pathname: string): boolean {
  return ANALYTICS_PATHS.includes(pathname);
}

export const PUBLIC_UTILITY_PREFIXES: readonly string[] = [
  "/login",
  "/signup",
  "/pending",
  "/wrong-tenant",
  "/auth",
  "/forgot-password",
  "/reset-password",
  // Print-friendly alias for the landing page (redirects to "/"). A redirect,
  // so it stays out of the sitemap.
  "/seminary",
  // Countable printed/QR entry points (ADR-018) — anonymous by definition.
  "/go",
  // QR mobile-upload hand-off (ADR-013). The phone opening /m/<token> is
  // anonymous; the HMAC token is its only capability (verified server-side).
  "/m",
  "/api/mobile-upload",
  // Machine-to-machine payment route (ADR-012). It authenticates itself by an
  // unguessable secret in its own path and has no browser session. (The
  // monthly-tuition sweep cron was retired 2026-11-05.) Listed narrowly, NOT as
  // "/api/payarc" -- /api/payarc/return is a payer redirect that needs its session.
  "/api/payarc/webhook",
  // Weekly lead drip (ADR-023). The cron route authenticates itself with CRON_SECRET; the
  // unsubscribe page and its RFC 8058 POST twin are opened by the lead from their inbox,
  // signed out, authenticated only by an HMAC token in the link.
  "/api/cron/drip",
  // Same-day finish-your-application reminder: same CRON_SECRET gate as the drip.
  "/api/cron/finish-reminder",
  "/unsubscribe",
  "/api/unsubscribe",
];

/**
 * Prefixes for proxy.ts's startsWith check. "/" is EXCLUDED on purpose — as a
 * prefix it matches every path in the app and would make the whole LMS public.
 * The proxy matches the root exactly instead; see isPublicPath.
 */
export const PUBLIC_PREFIXES: readonly string[] = [
  ...INDEXABLE_PAGES.map((page) => page.path).filter((path) => path !== "/"),
  ...PUBLIC_UTILITY_PREFIXES,
];

export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

/**
 * The signed-in app: the (app) route group roots plus /dev and /api. A
 * signed-out request here is sent to /login?next=. Anything that is neither
 * public nor app (a typo, a stale link) falls through to the not-found page
 * instead -- a visitor who mistypes an ad or email link used to hit a sign-in
 * wall that read as "this site is locked". Mirror app/(app)/* when adding a
 * route group root.
 */
export const APP_PREFIXES: readonly string[] = [
  "/about",
  "/account",
  "/admin",
  "/billing",
  "/certificates",
  "/courses",
  "/dashboard",
  "/files",
  "/grades",
  "/transcripts",
  "/dev",
  "/api",
];

export function isAppPath(pathname: string): boolean {
  return APP_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}
