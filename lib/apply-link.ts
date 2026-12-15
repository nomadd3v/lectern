// Library module: apply link.
import "server-only";
import type { createServiceClient } from "@/lib/supabase/service";
import { SITE_URL } from "@/lib/meta-capi";

/**
 * A one-tap sign-in link back into /apply for `email`, built as a token_hash link rather
 * than signInWithOtp: a PKCE link only completes in the browser that requested it (often the
 * Facebook in-app browser), so it would not survive being opened from Gmail/Chrome. The token
 * only ever goes to the mailbox, and the host is the fixed SITE_URL, never a request Origin
 * (an attacker-chosen Origin would leak the victim's token).
 *
 * If the link cannot be minted, falls back to the plain "continue" URL (the visitor then
 * signs in by email) so the email still goes out.
 */
export async function applySignInUrl(
  svc: ReturnType<typeof createServiceClient>,
  email: string,
  tenantSlug: string
): Promise<string> {
  const fallback = `${SITE_URL}/apply?continue=1&email=${encodeURIComponent(email)}`;
  try {
    const { data: link, error } = await svc.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: { data: { app_source: "lectern", tenant_slug: tenantSlug } },
    });
    const hashed = link?.properties?.hashed_token;
    if (error || !hashed) {
      console.error("[apply-link] generateLink failed", error?.status, error?.message);
      return fallback;
    }
    return `${SITE_URL}/auth/confirm?token_hash=${encodeURIComponent(hashed)}&type=magiclink&next=${encodeURIComponent("/apply")}`;
  } catch (e) {
    console.error("[apply-link] generateLink threw:", e);
    return fallback;
  }
}
