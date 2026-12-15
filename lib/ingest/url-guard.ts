/**
 * SSRF guard — PURE, synchronous, dependency-free (node:dns lives in the route).
 *
 * These functions are unit-tested directly by scripts/e2e-check.mjs WITHOUT a
 * running server, which is the whole point: the SSRF posture must be verifiable
 * in isolation. The route (app/api/ingest/fetch-url/route.ts) composes them with
 * an async `dns.lookup(..., { all: true })` step — resolve EVERY name, reject if
 * ANY resolved address is forbidden, and re-run the entire pipeline on every
 * redirect hop.
 *
 * Design: fail closed. Anything we can't parse or don't understand is treated as
 * forbidden. The forbidden ranges (task spec + security-review F-series):
 *   IPv4  0.0.0.0/8 · 10/8 · 100.64/10 · 127/8 · 169.254/16 (cloud metadata!) ·
 *         172.16/12 · 192.168/16
 *   IPv6  :: · ::1 · fc00::/7 · fe80::/10 · and ::ffff:v4-mapped forms of any
 *         forbidden IPv4 above.
 */

export const MAX_REDIRECTS = 3;
export const TIMEOUT_MS = 10_000;
export const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_MARKDOWN_BYTES = 200 * 1024; // ~200 KB

export const ALLOWED_CONTENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
]);

export type ShapeResult =
  | { ok: true; url: URL }
  | { ok: false; reason: string };

/**
 * Scheme gate: https:// only. Rejects http/file/ftp/data/blob/etc. and any
 * unparseable input. Returns the parsed URL so callers work from a normalized
 * object (homograph hosts are already punycoded by `new URL`, so an ASCII
 * hostname check fails closed on them — desirable).
 */
export function validateUrlShape(input: unknown): ShapeResult {
  if (typeof input !== "string" || input.length === 0) {
    return { ok: false, reason: "url must be a non-empty string" };
  }
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: "unparseable url" };
  }
  if (url.protocol !== "https:") {
    return { ok: false, reason: `scheme not allowed: ${url.protocol}` };
  }
  if (!url.hostname) {
    return { ok: false, reason: "url has no host" };
  }
  return { ok: true, url };
}

/**
 * The hostname to hand to dns.lookup / literal-IP checks. `new URL("https://[::1]/")`
 * yields hostname "[::1]" WITH brackets, and a zone id (fe80::1%eth0) must be
 * stripped too — both would break lookup and a naive range check.
 */
export function hostForLookup(url: URL): string {
  let h = url.hostname;
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  const pct = h.indexOf("%");
  if (pct !== -1) h = h.slice(0, pct);
  return h;
}

function ipv4ToInt(s: string): number | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = (n * 256 + v) >>> 0;
  }
  return n >>> 0;
}

function inV4Range(int: number, base: number, maskBits: number): boolean {
  const shift = 32 - maskBits;
  return (int >>> shift) === (base >>> shift);
}

function isForbiddenV4(int: number): boolean {
  return (
    inV4Range(int, 0x00000000, 8) || // 0.0.0.0/8
    inV4Range(int, 0x0a000000, 8) || // 10.0.0.0/8
    inV4Range(int, 0x64400000, 10) || // 100.64.0.0/10 (CGNAT)
    inV4Range(int, 0x7f000000, 8) || // 127.0.0.0/8 (loopback)
    inV4Range(int, 0xa9fe0000, 16) || // 169.254.0.0/16 (link-local + metadata)
    inV4Range(int, 0xac100000, 12) || // 172.16.0.0/12
    inV4Range(int, 0xc0a80000, 16) // 192.168.0.0/16
  );
}

/**
 * Parse an IPv6 literal (incl. `::` compression and trailing v4-mapped forms)
 * into 16 bytes, or null if it isn't valid IPv6.
 */
function ipv6ToBytes(input: string): number[] | null {
  let s = input.toLowerCase();
  let v4bytes: number[] | null = null;

  if (s.includes(".")) {
    const lastColon = s.lastIndexOf(":");
    if (lastColon === -1) return null;
    const v4 = ipv4ToInt(s.slice(lastColon + 1));
    if (v4 === null) return null;
    v4bytes = [(v4 >>> 24) & 0xff, (v4 >>> 16) & 0xff, (v4 >>> 8) & 0xff, v4 & 0xff];
    s = s.slice(0, lastColon); // strip ":v4"; head hextets remain
  }

  const parseGroups = (str: string): number[] | null => {
    if (str === "") return [];
    const out: number[] = [];
    for (const g of str.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      const v = parseInt(g, 16);
      out.push((v >>> 8) & 0xff, v & 0xff);
    }
    return out;
  };

  const dc = s.split("::");
  if (dc.length > 2) return null;

  const head = parseGroups(dc[0]);
  if (head === null) return null;
  const rawTail = dc.length === 2 ? parseGroups(dc[1]) : [];
  if (rawTail === null) return null;
  const tail = v4bytes ? rawTail.concat(v4bytes) : rawTail;

  const known = head.length + tail.length;
  if (known > 16) return null;

  if (dc.length === 2) {
    return head.concat(new Array(16 - known).fill(0)).concat(tail);
  }
  if (known !== 16) return null; // no "::" => must be fully specified
  return head.concat(tail);
}

function isForbiddenV6(b: number[]): boolean {
  // :: (unspecified) and ::1 (loopback)
  if (b.slice(0, 15).every((x) => x === 0) && (b[15] === 0 || b[15] === 1)) {
    return true;
  }
  // fc00::/7 (unique-local)
  if ((b[0] & 0xfe) === 0xfc) return true;
  // fe80::/10 (link-local)
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true;
  // ::ffff:a.b.c.d v4-mapped -> range-check the embedded v4
  const mapped =
    b.slice(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff;
  if (mapped) {
    const int = ((b[12] << 24) | (b[13] << 16) | (b[14] << 8) | b[15]) >>> 0;
    if (isForbiddenV4(int)) return true;
  }
  return false;
}

/**
 * True if `addr` (an IP string — either a dns.lookup result or a literal-IP
 * hostname) falls in any private/loopback/link-local/metadata/reserved range.
 * Fails closed: brackets/zone-ids are stripped defensively, and anything that
 * doesn't parse as an IP is treated as forbidden.
 */
export function isForbiddenAddress(addr: unknown): boolean {
  if (typeof addr !== "string" || addr.length === 0) return true;
  let a = addr.trim();
  if (a.startsWith("[") && a.endsWith("]")) a = a.slice(1, -1);
  const pct = a.indexOf("%");
  if (pct !== -1) a = a.slice(0, pct);

  if (a.includes(":")) {
    const bytes = ipv6ToBytes(a);
    if (!bytes) return true;
    return isForbiddenV6(bytes);
  }
  const int = ipv4ToInt(a);
  if (int === null) return true; // not a bare IP we understand -> fail closed
  return isForbiddenV4(int);
}

export type RedirectDecision =
  | { redirect: false }
  | { redirect: true; ok: true; url: URL }
  | { redirect: true; ok: false; reason: string };

/**
 * Given a response status + Location header + the URL it came from, decide
 * whether to follow and to WHERE. Resolves relative Locations against `base`
 * and re-applies the scheme/shape gate to the target. The caller still owes the
 * async DNS re-check on the returned URL's host before dialing it — a
 * redirect-to-private IP is the classic SSRF bypass, so every hop is resolved
 * and range-checked afresh, never trusted because hop 1 was clean.
 */
export function decideRedirect(
  status: number,
  location: string | null,
  base: string | URL
): RedirectDecision {
  if (status < 300 || status >= 400) return { redirect: false };
  if (!location) {
    return { redirect: true, ok: false, reason: "redirect without Location" };
  }
  let target: URL;
  try {
    target = new URL(location, base);
  } catch {
    return { redirect: true, ok: false, reason: "unparseable redirect target" };
  }
  const shape = validateUrlShape(target.href);
  if (!shape.ok) return { redirect: true, ok: false, reason: shape.reason };
  return { redirect: true, ok: true, url: shape.url };
}
