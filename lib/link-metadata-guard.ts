import { hostForLookup, isForbiddenAddress } from "@/lib/ingest/url-guard";

/**
 * Hosts fetchLinkMetadata may contact for a title lookup. Anything else just
 * fails to autofill (the teacher types the title). Matches the host itself or
 * any subdomain. Extend per deployment with LINK_METADATA_HOSTS (comma list).
 */
export const DEFAULT_METADATA_HOSTS = [
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "biblegateway.com",
  "blueletterbible.org",
  "biblehub.com",
  "bible.com",
  "ligonier.org",
  "desiringgod.org",
  "thegospelcoalition.org",
  "gotquestions.org",
  "wikipedia.org",
  "archive.org",
  "ccel.org",
  "docs.google.com",
  "drive.google.com",
];

export function metadataHostAllowed(
  hostname: string,
  extra: string = process.env.LINK_METADATA_HOSTS ?? ""
): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  const list = [
    ...DEFAULT_METADATA_HOSTS,
    ...extra
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  ];
  return list.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/**
 * Synchronous gate for one hop: https only, no credentials, allow-listed host,
 * and never an IP literal in a forbidden range. DNS resolution is checked by
 * the caller (async) with `resolvedAddressesSafe`.
 */
export function metadataUrlAllowed(url: URL): boolean {
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  const host = hostForLookup(url);
  // IP literals never appear on the allow-list; reject them outright.
  if (host.includes(":") || /^[\d.]+$/.test(host)) return false;
  return metadataHostAllowed(host);
}

/** Every resolved address must be public; an empty answer fails closed. */
export function resolvedAddressesSafe(addrs: { address: string }[]): boolean {
  return addrs.length > 0 && addrs.every((a) => !isForbiddenAddress(a.address));
}
