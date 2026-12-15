/**
 * Countable entry points (ADR-018). Each slug is a printable address —
 * lms.example.edu/go/<slug> — that records a hit and then redirects to a
 * real page. Handing out a distinct slug per surface (flyer QR, slide, church
 * website link) is how we tell them apart without a third-party shortener.
 *
 * Destinations are looked up from this map and never taken from the URL, so
 * /go/ can't be turned into an open redirect. An unknown slug 404s.
 */
export const TRACKED_LINKS: Record<string, { to: string; label: string }> = {
  // the client, 2026-08-10: the open-house QR should land on the landing page so
  // people can look around and then click Apply, not drop straight into a form.
  "open-house": { to: "/", label: "Open house QR / handout" },
  "courses": { to: "/program", label: "Core programme overview QR" },
  apply: { to: "/apply", label: "General printed apply link" },
  site: { to: "/", label: "Link from example.edu" },
  // Paid/ongoing channels (ad push from 2026-11-10). The fb-* slugs land on /apply
  // (the quick form) since 2026-11-11: the ads say "Apply now". One slug per audience so the
  // analytics "Where students come from" table can compare them; creatives within
  // a slug are told apart with ?v=<variant>.
  "fb-local": { to: "/apply", label: "Facebook/Instagram ads: local (Anytown area)" },
  "fb-region": { to: "/apply", label: "Facebook/Instagram ads: wider region" },
  "fb-retarget": { to: "/apply", label: "Facebook/Instagram ads: retargeting" },
  google: { to: "/", label: "Google ads / search" },
  // Google sitelinks land on their own pages but still go through /go/ so the
  // first-touch cookie is set. Sum google% in reporting for the channel total.
  "google-program": { to: "/program", label: "Google ads: program sitelink" },
  "google-apply": { to: "/apply", label: "Google ads: apply sitelink" },
  "google-believe": { to: "/what-we-believe", label: "Google ads: what we believe sitelink" },
  slide: { to: "/", label: "Slide or screen QR (church service)" },
  app: { to: "/", label: "Church app link" },
  email: { to: "/", label: "Email newsletter link" },
};

/** Cookie holding the first-touch source ("<slug>" or "<slug>:<variant>"). */
export const SOURCE_COOKIE = "ign_src";
export const SOURCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 60; // 60 days

const VARIANT_RE = /^[a-z0-9-]{1,32}$/;
// Mirrors the applications.source CHECK constraint (migration 040).
const SOURCE_RE = /^[a-z0-9:-]+$/;

/** A creative variant from `?v=`; anything malformed is ignored (null). */
export function parseVariant(raw: string | null | undefined): string | null {
  return raw != null && VARIANT_RE.test(raw) ? raw : null;
}

export function buildSourceValue(slug: string, variant: string | null): string {
  return variant ? `${slug}:${variant}` : slug;
}

/**
 * Re-validate a cookie value before it is stored on an application. The cookie is
 * client-controlled, so accept only a known slug with an optional valid variant.
 */
export function parseSourceCookie(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 64 || !SOURCE_RE.test(raw)) return null;
  const [slug, variant, ...rest] = raw.split(":");
  if (rest.length > 0 || !Object.hasOwn(TRACKED_LINKS, slug)) return null;
  if (variant !== undefined && parseVariant(variant) == null) return null;
  return raw;
}

export function trackedLinkTarget(slug: string): string | null {
  return TRACKED_LINKS[slug]?.to ?? null;
}
