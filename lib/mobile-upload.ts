// Library module: mobile upload.
import "server-only";
import crypto from "node:crypto";
import { STORAGE_BUCKET, sanitizeFilename } from "@/lib/storage-paths";

/**
 * QR mobile-upload hand-off (ADR-013). A stateless HMAC-signed capability token
 * carries authorization from the logged-in desktop to the anonymous phone — no
 * session table, no login on the phone. The token encodes who owns the upload
 * (`uid`), which surface (`kind` + `ctx`), a random session id (`sid`, the folder
 * the desktop polls), and an expiry. See ADR-013 for why this is a signed token
 * and not an `upload_sessions` row (ADR-002 DELETE-posture trap).
 */

// Server-only HMAC key. Prefers a dedicated UPLOAD_TOKEN_SECRET and falls back
// to the service-role secret (never leaves the server); rotating it just
// invalidates in-flight 15-minute tokens.
const SECRET = process.env.UPLOAD_TOKEN_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

export const UPLOAD_BUCKET = STORAGE_BUCKET;
export const TOKEN_TTL_MS = 15 * 60 * 1000;

// Server-enforced limits — the public mint endpoint applies these; the client
// `accept=`/`capture=` is UX only and never trusted.
export const MAX_FILES = 10;
export const MAX_BYTES = 50 * 1024 * 1024;
export const ALLOWED_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
] as const;

export type UploadKind = "application" | "submission" | "material";
export type UploadContext = Record<string, string>;

export type UploadTokenPayload = {
  uid: string;
  kind: UploadKind;
  ctx: UploadContext;
  sid: string;
  exp: number;
};

function hmac(body: string): string {
  return crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
}

export function signUploadToken(
  input: Omit<UploadTokenPayload, "sid" | "exp"> &
    Partial<Pick<UploadTokenPayload, "sid" | "exp">>
): { token: string; sid: string; exp: number } {
  const sid = input.sid ?? crypto.randomUUID();
  const exp = input.exp ?? Date.now() + TOKEN_TTL_MS;
  const payload: UploadTokenPayload = {
    uid: input.uid,
    kind: input.kind,
    ctx: input.ctx,
    sid,
    exp,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { token: `${body}.${hmac(body)}`, sid, exp };
}

export function verifyUploadToken(token: string): UploadTokenPayload | null {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const expected = hmac(body);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload: UploadTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    return null;
  }
  if (!payload.exp || Date.now() > payload.exp) return null;
  return payload;
}

/**
 * The Storage prefix a session's files land in. Keeps each surface's
 * RLS-matched segment in place (ADR-013) so the desktop can list it.
 */
export function uploadPrefix(p: UploadTokenPayload): string {
  switch (p.kind) {
    case "application":
      return `applications/${p.uid}/${p.sid}`;
    case "submission":
      return `submissions/${p.ctx.courseId}/${p.ctx.assignmentId}/${p.uid}/${p.sid}`;
    case "material":
      return `materials/${p.ctx.courseId}/${p.ctx.lessonId}/${p.sid}`;
  }
}

export function uploadObjectPath(p: UploadTokenPayload, filename: string): string {
  return `${uploadPrefix(p)}/${Date.now()}-${sanitizeFilename(filename)}`;
}

/** Validate a per-file mint request against the server-side limits. */
export function checkFileAllowed(
  contentType: string,
  size: number
): string | null {
  if (!ALLOWED_CONTENT_TYPES.includes(contentType as (typeof ALLOWED_CONTENT_TYPES)[number])) {
    return "Unsupported file type.";
  }
  if (size > MAX_BYTES) return "File is too large (50 MB max).";
  return null;
}
