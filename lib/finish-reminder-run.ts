// Library module: finish reminder run.
import "server-only";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { sendDripEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/meta-capi";
import { MAX_SENDS_PER_RUN, dripEnabled, firstName, signUnsubscribeToken } from "@/lib/drip";
import { renderFinishReminderEmail } from "@/lib/drip-render";
import { supabaseStore, type DripMailer, type DripResult, type DripStore } from "@/lib/drip-run";
import { FINISH_REMINDER_STEP, inSendingHours, oldestReminderLead, reminderDue } from "@/lib/finish-reminder";
import { applySignInUrl } from "@/lib/apply-link";

/**
 * Same-day "finish your application" reminder, run hourly by
 * /api/cron/finish-reminder. One reminder per quick-start draft, claimed in drip_sends as
 * step 0 so overlapping runs cannot double-send. Same on/off switch, unsubscribe list and
 * stop rules as the weekly drip (ADR-023): a submitted application, an approved student or an
 * unsubscribed address is never mailed.
 */
export async function runFinishReminders(deps: {
  store: DripStore;
  mail: DripMailer;
  /** Fresh sign-in link back into /apply for this address. */
  link: (email: string) => Promise<string>;
  now: Date;
  env?: Record<string, string | undefined>;
  siteUrl?: string;
}): Promise<DripResult> {
  const env = deps.env ?? process.env;
  const siteUrl = deps.siteUrl ?? SITE_URL;
  const none = (reason: string, ran = false): DripResult => ({ ran, reason, considered: 0, sent: 0, failed: 0, skippedStopped: 0 });

  if (!dripEnabled(env)) return none("disabled");
  const secret = env.DRIP_UNSUB_SECRET?.trim();
  if (!secret) return none("DRIP_UNSUB_SECRET missing");
  if (!inSendingHours(deps.now)) return none("outside sending hours", true);

  const leads = (await deps.store.candidates(oldestReminderLead(deps.now), deps.now)).filter((l) => l.kind === "application");
  const sent = await deps.store.sentSteps(leads.map((l) => l.id));
  const due = leads
    .filter((l) => reminderDue(l.createdAt, deps.now) && !sent.get(l.id)?.has(FINISH_REMINDER_STEP))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (due.length === 0) return { ...none("nothing due", true), considered: leads.length };

  const stopped = await deps.store.stoppedEmails(due);
  let nSent = 0, nFailed = 0, nStopped = 0;
  const seen = new Set<string>();
  for (const lead of due) {
    if (nSent >= MAX_SENDS_PER_RUN) break;
    const email = lead.email.toLowerCase();
    if (stopped.has(email)) { nStopped++; continue; }
    if (seen.has(email)) continue;
    seen.add(email);

    if (!(await deps.store.claim(lead, FINISH_REMINDER_STEP))) continue;

    const t = encodeURIComponent(signUnsubscribeToken(lead.id, secret));
    const unsubscribeUrl = `${siteUrl}/unsubscribe?t=${t}`;
    const finishUrl = await deps.link(email);
    const { subject, html, text } = renderFinishReminderEmail({ firstName: firstName(lead.fullName), siteUrl, unsubscribeUrl, finishUrl });
    const ok = await deps.mail({ to: email, subject, html, text, unsubscribeUrl, unsubscribePostUrl: `${siteUrl}/api/unsubscribe?t=${t}` });
    if (ok) nSent++;
    else {
      nFailed++;
      await deps.store.release(lead, FINISH_REMINDER_STEP);
    }
  }
  return { ran: true, considered: leads.length, sent: nSent, failed: nFailed, skippedStopped: nStopped };
}

/** Production wiring for the cron route. */
export async function runFinishRemindersForDefaultTenant(now = new Date()): Promise<DripResult> {
  if (!dripEnabled()) return { ran: false, reason: "disabled", considered: 0, sent: 0, failed: 0, skippedStopped: 0 };
  if (!serviceConfigured()) return { ran: false, reason: "SUPABASE_SERVICE_ROLE_KEY unset", considered: 0, sent: 0, failed: 0, skippedStopped: 0 };
  const slug = (process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ?? "main").trim().toLowerCase();
  const svc = createServiceClient();
  const { data: tenant, error } = await svc.from("tenants").select("id, slug").eq("slug", slug).maybeSingle();
  if (error || !tenant) throw new Error(`finish reminder: tenant ${slug} not found`);
  return runFinishReminders({
    store: supabaseStore(tenant.id),
    mail: sendDripEmail,
    link: (email) => applySignInUrl(svc, email, tenant.slug),
    now,
  });
}
