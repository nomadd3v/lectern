// Library module: announcement send.
import "server-only";
import { randomUUID } from "node:crypto";
import { ANNOUNCEMENT_KEY, applySkip, selectRecipients, type Recipient, type Source } from "@/lib/announcement";
import { firstName, signUnsubscribeToken } from "@/lib/drip";
import { renderAnnouncementEmail } from "@/lib/drip-render";
import { sendDripEmail } from "@/lib/email";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { requireTenant } from "@/lib/tenant";

// Runs the one-time restructure announcement inside the deployed app, because
// DRIP_UNSUB_SECRET is a Vercel "sensitive" var that no machine can read. Mirrors
// scripts/send-restructure-announcement.ts (kept as a separate copy on purpose).

/** Same pace as the drip sender (Resend allows 2 requests a second). */
const SEND_GAP_MS = 600;

type Row = Record<string, unknown>;

export type AnnouncementResult = {
  mode: "dry-run" | "send";
  recipients: { email: string; source: Source; alreadySent: boolean }[];
  /** Skip addresses that actually matched a recipient. */
  skipped: string[];
  toSend: number;
  sent: number;
  failed: { email: string; error: string }[];
};

export async function runRestructureAnnouncement(opts: {
  send: boolean;
  skip: string[];
}): Promise<AnnouncementResult> {
  if (!serviceConfigured()) throw new Error("SUPABASE_SERVICE_ROLE_KEY unset");
  const secret = process.env.DRIP_UNSUB_SECRET?.trim();
  if (!secret) throw new Error("DRIP_UNSUB_SECRET unset");
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

  const db = createServiceClient();
  // announcement_sends is not in the generated types (migration 049), so go untyped as the script does.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q = (t: string) => (db as any).from(t);
  const must = <T,>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
    if (r.error) throw new Error(`${what}: ${r.error.message}`); // fail closed
    return (r.data ?? []) as T;
  };

  const tenantId = (await requireTenant()).id;

  // Every read passes the tenant explicitly (service role bypasses RLS).
  const [info, apps, profs, enrols, sup] = await Promise.all([
    q("info_requests").select("email, full_name").eq("tenant_id", tenantId).is("deleted_at", null).not("consented_at", "is", null).limit(5000),
    q("applications").select("email, full_name, status").eq("tenant_id", tenantId).is("deleted_at", null).not("email", "is", null).limit(5000),
    q("profiles").select("id, email, full_name, role, status, archived_at").eq("tenant_id", tenantId).limit(5000),
    q("enrollments").select("student_id, status").eq("tenant_id", tenantId).limit(20000),
    q("email_suppressions").select("email").eq("tenant_id", tenantId).limit(20000),
  ]);

  const selected = selectRecipients({
    infoLeads: must<Row[]>(info, "info_requests").map((r) => ({ email: r.email as string | null, fullName: r.full_name as string | null })),
    applications: must<Row[]>(apps, "applications").map((r) => ({ email: r.email as string | null, fullName: r.full_name as string | null, status: String(r.status) })),
    profiles: must<Row[]>(profs, "profiles").map((r) => ({ id: String(r.id), email: r.email as string | null, fullName: r.full_name as string | null, role: String(r.role), status: String(r.status), archivedAt: (r.archived_at as string | null) ?? null })),
    enrollments: must<Row[]>(enrols, "enrollments").map((r) => ({ studentId: String(r.student_id), status: String(r.status) })),
    suppressed: must<Row[]>(sup, "email_suppressions").map((r) => String(r.email)),
  });

  // Skipped people are removed before the already-sent filter and never get a claim row.
  const { kept: recipients, matched: skipped } = applySkip(selected, opts.skip);

  const already = new Set(
    must<Row[]>(await q("announcement_sends").select("email").eq("tenant_id", tenantId).eq("announcement", ANNOUNCEMENT_KEY).limit(20000), "announcement_sends").map((r) => String(r.email)),
  );
  const todo = recipients.filter((r) => !already.has(r.email));

  const result: AnnouncementResult = {
    mode: opts.send ? "send" : "dry-run",
    recipients: recipients.map((r) => ({ email: r.email, source: r.source, alreadySent: already.has(r.email) })),
    skipped,
    toSend: todo.length,
    sent: 0,
    failed: [],
  };
  if (!opts.send) return result;

  for (const r of todo as Recipient[]) {
    const id = randomUUID(); // doubles as the unsubscribe-token subject (see lib/drip-unsubscribe.ts)
    const claim = await q("announcement_sends").insert({ id, tenant_id: tenantId, announcement: ANNOUNCEMENT_KEY, email: r.email });
    if (claim.error) {
      if (claim.error.code === "23505") continue; // someone else already claimed it
      throw new Error(`claim ${r.email}: ${claim.error.message}`);
    }
    const token = encodeURIComponent(signUnsubscribeToken(id, secret));
    const mail = renderAnnouncementEmail({
      firstName: firstName(r.fullName),
      siteUrl,
      unsubscribeUrl: `${siteUrl}/unsubscribe?t=${token}`,
    });
    const ok = await sendDripEmail({
      to: r.email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      unsubscribeUrl: `${siteUrl}/unsubscribe?t=${token}`,
      unsubscribePostUrl: `${siteUrl}/api/unsubscribe?t=${token}`,
    });
    if (ok) result.sent++;
    else {
      // No in-app deletes (ADR-002): the claim row stays, so a re-run will NOT retry this address.
      // Failed addresses are reported and followed up by hand.
      result.failed.push({ email: r.email, error: "send failed (not retried)" });
    }
    await new Promise((res) => setTimeout(res, SEND_GAP_MS));
  }
  return result;
}
