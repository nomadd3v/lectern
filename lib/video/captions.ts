import "server-only";

/**
 * Cloudflare Stream captions client (server-only). Used by the "Draft study
 * notes from class video" card. Needs a Stream-scoped API token, which is a
 * DIFFERENT credential from the signing key the player uses (lib/video/index.ts).
 *
 *   CF_ACCOUNT_ID        Cloudflare account id
 *   CF_STREAM_API_TOKEN  API token scoped to Stream only (Bearer)
 *
 * Unset = the feature is inert (isCaptionsConfigured() false). The token is
 * sent only in the Authorization header; nothing here logs it, the request
 * URL, or response bodies.
 */

const API = "https://api.cloudflare.com/client/v4";
const TIMEOUT_MS = 20_000;

export type CaptionStatus = "inprogress" | "ready" | "error";
export type CaptionTrack = { language: string; generated: boolean; status: CaptionStatus };

type Cfg = { accountId: string; token: string };

function config(env: Record<string, string | undefined> = process.env): Cfg | null {
  const accountId = env.CF_ACCOUNT_ID?.trim();
  const token = env.CF_STREAM_API_TOKEN?.trim();
  if (!accountId || !token) return null;
  // Account ids are 32 hex chars; refuse anything that could alter the path.
  if (!/^[A-Za-z0-9]{16,64}$/.test(accountId)) return null;
  return { accountId, token };
}

/** True only when both env vars are present. */
export function isCaptionsConfigured(): boolean {
  return config() !== null;
}

export class CaptionsError extends Error {}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const cfg = config();
  if (!cfg) throw new CaptionsError("class-video captions are not configured");
  let res: Response;
  try {
    res = await fetch(`${API}/accounts/${cfg.accountId}/stream/${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${cfg.token}`, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new CaptionsError("Couldn't reach Cloudflare Stream. Try again shortly.");
  }
  return res;
}

function assertUid(uid: string): void {
  if (!/^[A-Za-z0-9]{16,64}$/.test(uid)) throw new CaptionsError("invalid video id");
}

/** Caption tracks on a video (any language). */
export async function listCaptions(uid: string): Promise<CaptionTrack[]> {
  assertUid(uid);
  const res = await call(`${uid}/captions`);
  if (!res.ok) throw new CaptionsError(`Cloudflare Stream returned ${res.status} listing captions.`);
  const json = (await res.json()) as { result?: unknown };
  const rows = Array.isArray(json.result) ? json.result : [];
  const tracks: CaptionTrack[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const o = r as { language?: unknown; generated?: unknown; status?: unknown };
    if (typeof o.language !== "string") continue;
    const status: CaptionStatus =
      o.status === "ready" || o.status === "error" ? o.status : "inprogress";
    tracks.push({ language: o.language, generated: o.generated === true, status });
  }
  return tracks;
}

/** Start AI caption generation for English (takes minutes for a long class). */
export async function generateCaptions(uid: string): Promise<void> {
  assertUid(uid);
  const res = await call(`${uid}/captions/en/generate`, { method: "POST" });
  // 409-style "already exists / in progress" is fine: the caller polls the list.
  if (!res.ok && res.status !== 409) {
    throw new CaptionsError(`Cloudflare Stream returned ${res.status} starting caption generation.`);
  }
}

/** WebVTT text for a caption track (the language the list call reported). */
export async function fetchCaptionsVtt(uid: string, language = "en"): Promise<string> {
  assertUid(uid);
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language)) throw new CaptionsError("invalid caption language");
  const res = await call(`${uid}/captions/${language}/vtt`);
  if (!res.ok) throw new CaptionsError(`Cloudflare Stream returned ${res.status} fetching captions.`);
  return res.text();
}
