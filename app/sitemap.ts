// Sitemap generator.
import type { MetadataRoute } from "next";
import { INDEXABLE_PAGES } from "@/lib/public-routes";

const base =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

/**
 * Generated from the one public-route list (lib/public-routes.ts), so a new
 * signed-out page appears here automatically instead of being remembered.
 * Everything else in the LMS is auth-gated and deliberately absent.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return INDEXABLE_PAGES.map((page) => ({
    url: `${base}${page.path}`,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
