import type { MetadataRoute } from "next";
import { INDEXABLE_PAGES } from "@/lib/public-routes";

/**
 * The LMS is almost entirely auth-gated (proxy.ts redirects signed-out users
 * to /login), so only the genuinely public pages are meant to be indexed. The
 * allow list is generated from lib/public-routes.ts alongside the sitemap —
 * add a public page there and both follow.
 *
 * The disallow list stays explicit: it names auth screens, redirectors and
 * signed-in areas, and being wrong here is worse than being verbose.
 */
const base =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: INDEXABLE_PAGES.map((page) => page.path),
      disallow: [
        // Countable entry points (ADR-018) — redirectors, not pages.
        "/go",
        "/unsubscribe",
        "/login",
        "/signup",
        "/pending",
        "/forgot-password",
        "/reset-password",
        "/auth",
        "/dashboard",
        "/admin",
        "/courses",
        "/account",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
