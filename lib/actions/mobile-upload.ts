"use server";

/**
 * Server actions for the QR mobile-upload hand-off (ADR-013). The desktop mints a
 * capability token (`createMobileUploadToken`) and polls the session folder
 * (`listMobileUploads`). Both run as the logged-in user; the phone never gets a
 * session — it presents the HMAC token to the public mint endpoint instead.
 */

import { createClient } from "@/lib/supabase/server";
import {
  UPLOAD_BUCKET,
  signUploadToken,
  uploadPrefix,
  type UploadKind,
  type UploadContext,
} from "@/lib/mobile-upload";

export type MintResult = { token: string; sid: string } | { error: string };

export async function createMobileUploadToken(
  kind: UploadKind,
  ctx: UploadContext
): Promise<MintResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Please sign in first." };

  // Per-kind authorization. Application is self-scoped (the path is
  // applications/<uid>/…, so the token can only ever write to the caller's own
  // folder). Submission/material authorization is added when those surfaces are
  // wired — reject them here until then so the action can't be abused directly.
  if (kind !== "application") {
    return { error: "Not available yet." };
  }

  const { token, sid } = signUploadToken({ uid: user.id, kind, ctx });
  return { token, sid };
}

export type MobileFile = { path: string; name: string };

export async function listMobileUploads(
  sid: string,
  kind: UploadKind,
  ctx: UploadContext
): Promise<{ files: MobileFile[] }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { files: [] };

  // Reconstruct the prefix from the SESSION's uid (never a client-supplied one),
  // so a caller can only ever list their own folder. The list itself is also
  // RLS-gated (path-based SELECT), so this is uid-scoped twice over.
  const prefix = uploadPrefix({ uid: user.id, kind, ctx, sid, exp: 0 });
  const { data } = await supabase.storage
    .from(UPLOAD_BUCKET)
    .list(prefix, { sortBy: { column: "created_at", order: "asc" } });

  const files = (data ?? [])
    .filter((entry) => entry.id) // skip folder placeholders
    .map((entry) => ({ path: `${prefix}/${entry.name}`, name: entry.name }));
  return { files };
}
