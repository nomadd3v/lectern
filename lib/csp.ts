// Content-Security-Policy builder. Pure (no Next imports) so next.config.ts and the tests share it.
//
// Next.js injects small inline bootstrap scripts, so script-src keeps 'unsafe-inline'
// (a nonce-based policy would force every page to render dynamically). The policy still
// removes the large wins: no plugins, no foreign frames, no base-tag hijack, no form
// posts to other origins, and scripts/frames only from the hosts this app really uses.

/** Third-party hosts the app loads on purpose (analytics, embeds, payment SDK, document viewer). */
const ANALYTICS_SCRIPT = [
  "https://www.googletagmanager.com",
  "https://www.clarity.ms",
  "https://connect.facebook.net",
];
const ANALYTICS_CONNECT = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://*.analytics.google.com",
  "https://www.clarity.ms",
  "https://*.clarity.ms",
  "https://www.facebook.com",
];
const VIDEO_FRAMES = [
  "https://www.youtube-nocookie.com",
  "https://www.youtube.com",
  "https://*.cloudflarestream.com",
];
const OFFICE_VIEWER = "https://view.officeapps.live.com";
const PAYMENT_HOSTS = ["https://*.payarc.net"];
const JQUERY = "https://code.jquery.com"; // loaded on demand by the payment-fields SDK

export interface CspOptions {
  /** NEXT_PUBLIC_SUPABASE_URL; its origin (and the wss twin) is allowed for API, storage and realtime. */
  supabaseUrl?: string;
  /** Dev servers need eval for hot reload; production never gets it. */
  dev?: boolean;
}

/** Origin of a URL, or undefined when it is missing or malformed. */
function originOf(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

/** Build the policy string for the given options. */
export function buildCsp({ supabaseUrl, dev = false }: CspOptions = {}): string {
  const supabase = originOf(supabaseUrl);
  const supabaseWs = supabase?.replace(/^http/, "ws");
  const own = supabase ? [supabase] : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), ...ANALYTICS_SCRIPT, ...PAYMENT_HOSTS, JQUERY],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "media-src": ["'self'", "blob:", ...own, "https://*.cloudflarestream.com"],
    "connect-src": ["'self'", ...own, ...(supabaseWs ? [supabaseWs] : []), ...ANALYTICS_CONNECT, ...PAYMENT_HOSTS, ...(dev ? ["ws:", "http://localhost:*"] : [])],
    "frame-src": ["'self'", ...own, ...VIDEO_FRAMES, OFFICE_VIEWER, ...PAYMENT_HOSTS],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'self'"],
  };
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(" ")}`)
    .join("; ");
}
