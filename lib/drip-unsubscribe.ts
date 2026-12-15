// Library module: drip unsubscribe.
import "server-only";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { verifyUnsubscribeToken } from "@/lib/drip";

/**
 * Honour an unsubscribe link (ADR-023). Idempotent: opening it twice is fine. The
 * suppression is keyed by email, so it also covers any later "Request info" from the same
 * address. Returns false only when the token is not genuine or the write failed.
 */
export async function unsubscribeByToken(token: string | null | undefined): Promise<boolean> {
  const secret = process.env.DRIP_UNSUB_SECRET?.trim();
  if (!secret || !serviceConfigured()) return false;
  const id = verifyUnsubscribeToken(token, secret);
  if (!id) return false;

  const svc = createServiceClient();
  // The token's id is either an info request or a quick-start application (UUIDs never collide).
  const { data: req, error } = await svc.from("info_requests").select("tenant_id, email").eq("id", id).maybeSingle();
  if (error) return false;
  let lead: { tenant_id: string; email: string | null } | null = req;
  if (!lead) {
    const { data: app, error: appErr } = await svc.from("applications").select("tenant_id, email").eq("id", id).maybeSingle();
    if (appErr) return false;
    lead = app;
  }
  const loose = svc as unknown as { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!lead) {
    // A one-time announcement (migration 049) to someone with no lead row, e.g. a student:
    // the token id is the announcement_sends row id.
    const { data: ann, error: annErr } = await loose
      .from("announcement_sends")
      .select("tenant_id, email")
      .eq("id", id)
      .maybeSingle();
    if (annErr) return false;
    lead = (ann as { tenant_id: string; email: string | null } | null) ?? null;
  }
  if (!lead || !lead.email) return false;

  const { error: insErr } = await loose
    .from("email_suppressions")
    .upsert({ tenant_id: lead.tenant_id, email: lead.email.toLowerCase(), reason: "unsubscribe" }, { onConflict: "tenant_id,email", ignoreDuplicates: true });
  if (insErr) {
    console.error("[drip] unsubscribe failed:", insErr.message);
    return false;
  }
  return true;
}
