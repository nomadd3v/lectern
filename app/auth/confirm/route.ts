// Route handler for `/auth/confirm`.
import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";
import { type EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isSafeInternalPath } from "@/lib/safe-redirect";

/**
 * Email link callback (magic-link apply, signup confirmation, password recovery).
 * Establishes the session, then lands the user on `next` (apply/reset-password) or
 * /pending by default.
 *
 * Two link shapes are handled because @supabase/ssr defaults to the PKCE flow:
 * - **PKCE** (`?code=…`) — the default Magic Link / signInWithOtp template. The
 *   code-verifier cookie was set on THIS origin when the link was requested, so
 *   `exchangeCodeForSession` completes here. (This is the flow that was silently
 *   failing — nothing exchanged the code, and the link's origin didn't match.)
 * - **token_hash** (`?token_hash=…&type=…`) — custom-templated links.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const rawNext = searchParams.get("next");
  const next =
    isSafeInternalPath(rawNext)
      ? rawNext
      : type === "recovery"
        ? "/reset-password"
        : "/pending";

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect(next);
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (!error) redirect(next);
  }
  redirect("/login?error=confirmation");
}
