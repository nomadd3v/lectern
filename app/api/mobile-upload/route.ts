// Route handler for `/api/mobile-upload`.
import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import {
  UPLOAD_BUCKET,
  MAX_FILES,
  verifyUploadToken,
  uploadPrefix,
  uploadObjectPath,
  checkFileAllowed,
} from "@/lib/mobile-upload";

/**
 * Public mint endpoint for the QR mobile-upload hand-off (ADR-013). The phone is
 * anonymous; authorization is the HMAC-signed capability token minted by the
 * logged-in desktop. We verify the token + enforce limits server-side (never
 * trusting the client), then mint a one-time signed upload URL scoped to the
 * owner-uid path so the phone uploads direct-to-bucket. Requires the service role.
 */
export async function POST(request: NextRequest): Promise<Response> {
  if (!serviceConfigured()) {
    return NextResponse.json({ error: "Uploads aren’t configured yet." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const { token, filename, contentType, size } = (body ?? {}) as Record<string, unknown>;
  if (
    typeof token !== "string" ||
    typeof filename !== "string" ||
    typeof contentType !== "string" ||
    typeof size !== "number"
  ) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }

  const payload = verifyUploadToken(token);
  if (!payload) {
    return NextResponse.json({ error: "This upload link has expired." }, { status: 403 });
  }
  const limitErr = checkFileAllowed(contentType, size);
  if (limitErr) {
    return NextResponse.json({ error: limitErr }, { status: 400 });
  }

  const svc = createServiceClient();

  // Bound abuse of the public endpoint: cap files per session (the 15-min token
  // bounds the window; this bounds the count).
  const { data: existing } = await svc.storage.from(UPLOAD_BUCKET).list(uploadPrefix(payload));
  if ((existing?.length ?? 0) >= MAX_FILES) {
    return NextResponse.json({ error: "Upload limit reached for this session." }, { status: 429 });
  }

  const path = uploadObjectPath(payload, filename);
  const { data, error } = await svc.storage.from(UPLOAD_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    return NextResponse.json({ error: "Could not start the upload." }, { status: 500 });
  }
  return NextResponse.json({ path: data.path, uploadToken: data.token });
}
