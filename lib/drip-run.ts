// Library module: drip run.
import "server-only";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { sendDripEmail } from "@/lib/email";
import { SITE_URL } from "@/lib/meta-capi";
import {
  type LeadKind,
  FINISHED_APPLICATION_STATUSES,
  MAX_SENDS_PER_RUN,
  dripEnabled,
  dripSince,
  firstName,
  oldestRelevantLead,
  signUnsubscribeToken,
  stepToSend,
  type DripStep,
} from "@/lib/drip";
import { renderDripEmail } from "@/lib/drip-render";

/**
 * The weekly drip runner (ADR-023). Everything it needs from the outside world is behind
 * `DripStore` / `DripMailer`, so lib/drip-run.test.ts drives the whole thing with fakes and
 * never touches Supabase or Resend.
 */

export type Lead = { kind: LeadKind; id: string; tenantId: string; email: string; fullName: string; createdAt: Date };

export interface DripStore {
  /** Leads (info requests and quick-start applications) created in [from, to]. */
  candidates(from: Date, to: Date): Promise<Lead[]>;
  /** Steps already claimed/sent, per lead id. */
  sentSteps(ids: string[]): Promise<Map<string, Set<number>>>;
  /** Of these emails (lowercase), the ones that must not be mailed (tenant-scoped via the lead). */
  stoppedEmails(leads: Lead[]): Promise<Set<string>>;
  /** Insert the (lead, step) claim. false when it already exists (another run got it). */
  claim(lead: Lead, step: DripStep | 0): Promise<boolean>;
  /** Drop a claim whose send failed, so the next run retries it. */
  release(lead: Lead, step: DripStep | 0): Promise<void>;
}

export type DripMailer = (m: {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl: string;
  unsubscribePostUrl: string;
}) => Promise<boolean>;

export type DripResult = {
  ran: boolean;
  reason?: string;
  considered: number;
  sent: number;
  failed: number;
  skippedStopped: number;
};

const none = (reason: string): DripResult => ({ ran: false, reason, considered: 0, sent: 0, failed: 0, skippedStopped: 0 });

export async function runDrip(deps: {
  store: DripStore;
  mail: DripMailer;
  now: Date;
  env?: Record<string, string | undefined>;
  siteUrl?: string;
}): Promise<DripResult> {
  const env = deps.env ?? process.env;
  const siteUrl = deps.siteUrl ?? SITE_URL;

  if (!dripEnabled(env)) return none("disabled");
  const since = dripSince(env);
  if (!since) return none("DRIP_SINCE missing or invalid");
  const secret = env.DRIP_UNSUB_SECRET?.trim();
  if (!secret) return none("DRIP_UNSUB_SECRET missing");

  const leads = await deps.store.candidates(oldestRelevantLead(deps.now, since), deps.now);
  const sent = await deps.store.sentSteps(leads.map((l) => l.id));

  // One drip per person: when an address is both an info request and a quick-start (or
  // submitted twice), the EARLIEST lead owns the schedule.
  const owner = new Map<string, Lead>();
  for (const l of [...leads].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const e = l.email.toLowerCase();
    if (!owner.has(e)) owner.set(e, l);
  }
  const unique = [...owner.values()];

  // Cheap, DB-free pass first: who has a step in its window right now?
  const due = unique
    .map((lead) => ({ lead, step: stepToSend({ createdAt: lead.createdAt, now: deps.now, since, sent: sent.get(lead.id) ?? new Set() }) }))
    .filter((d): d is { lead: Lead; step: DripStep } => d.step !== null);
  if (due.length === 0) return { ...none("nothing due"), ran: true, considered: leads.length };

  const stopped = await deps.store.stoppedEmails(due.map((d) => d.lead));

  let nSent = 0, nFailed = 0, nStopped = 0;
  const seenEmails = new Set<string>(); // one mail per address per run, even across duplicate leads
  for (const { lead, step } of due) {
    if (nSent >= MAX_SENDS_PER_RUN) break;
    const email = lead.email.toLowerCase();
    if (stopped.has(email)) { nStopped++; continue; }
    if (seenEmails.has(email)) continue;
    seenEmails.add(email);

    if (!(await deps.store.claim(lead, step))) continue; // someone else already sent it

    const token = signUnsubscribeToken(lead.id, secret);
    const { subject, html, text } = renderDripEmail({
      step,
      firstName: firstName(lead.fullName),
      siteUrl,
      unsubscribeUrl: `${siteUrl}/unsubscribe?t=${encodeURIComponent(token)}`,
    });
    const ok = await deps.mail({
      to: email,
      subject,
      html,
      text,
      unsubscribeUrl: `${siteUrl}/unsubscribe?t=${encodeURIComponent(token)}`,
      unsubscribePostUrl: `${siteUrl}/api/unsubscribe?t=${encodeURIComponent(token)}`,
    });
    if (ok) nSent++;
    else {
      nFailed++;
      await deps.store.release(lead, step);
    }
  }
  return { ran: true, considered: leads.length, sent: nSent, failed: nFailed, skippedStopped: nStopped };
}

// ── Supabase-backed store ────────────────────────────────────────────────────

// drip_sends / email_suppressions (migration 045) are not in the generated types yet.
type Loose = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export function supabaseStore(tenantId: string): DripStore {
  const svc = createServiceClient();
  const loose = svc as unknown as Loose;
  const chunks = <T,>(xs: T[], n = 100): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

  async function infoRequests(from: Date, to: Date): Promise<Lead[]> {
    const { data, error } = await svc
      .from("info_requests")
      .select("id, tenant_id, email, full_name, created_at")
      .eq("tenant_id", tenantId)
      .is("deleted_at", null)
      .not("consented_at", "is", null)
      .gte("created_at", from.toISOString())
      .lte("created_at", to.toISOString())
      .order("created_at", { ascending: true })
      .limit(2000);
    if (error) throw new Error(`drip info requests: ${error.message}`);
    return (data ?? []).map((r) => ({
      kind: "info_request" as const, id: r.id, tenantId: r.tenant_id, email: r.email, fullName: r.full_name, createdAt: new Date(r.created_at),
    }));
  }

  // Every quick-start lead: sending that form is the agreement to be contacted (product decision,
  // 2026-12-05), including the few from before the form said so. Only drafts: a submitted
  // application ends the drip anyway.
  async function quickStartLeads(from: Date, to: Date): Promise<Lead[]> {
    const { data, error } = await loose
      .from("applications")
      .select("id, tenant_id, email, full_name, created_at")
      .eq("tenant_id", tenantId)
      .eq("status", "draft")
      .is("deleted_at", null)
      .not("email", "is", null)
      .gte("created_at", from.toISOString())
      .lte("created_at", to.toISOString())
      .order("created_at", { ascending: true })
      .limit(2000);
    if (error) throw new Error(`drip quick-start leads: ${error.message}`);
    return ((data ?? []) as { id: string; tenant_id: string; email: string; full_name: string | null; created_at: string }[]).map((r) => ({
      kind: "application" as const, id: r.id, tenantId: r.tenant_id, email: r.email, fullName: r.full_name ?? "", createdAt: new Date(r.created_at),
    }));
  }

  return {
    async candidates(from, to) {
      const [reqs, apps] = await Promise.all([infoRequests(from, to), quickStartLeads(from, to)]);
      return [...reqs, ...apps];
    },

    async sentSteps(ids) {
      const out = new Map<string, Set<number>>();
      for (const part of chunks(ids)) {
        const { data, error } = await loose.from("drip_sends").select("lead_id, step").in("lead_id", part);
        if (error) throw new Error(`drip sentSteps: ${error.message}`);
        for (const r of (data ?? []) as { lead_id: string; step: number }[]) {
          if (!out.has(r.lead_id)) out.set(r.lead_id, new Set());
          out.get(r.lead_id)!.add(r.step);
        }
      }
      return out;
    },

    async stoppedEmails(leads) {
      const emails = [...new Set(leads.map((l) => l.email.toLowerCase()))];
      const stop = new Set<string>();
      for (const part of chunks(emails)) {
        const [sup, apps, studs] = await Promise.all([
          loose.from("email_suppressions").select("email").eq("tenant_id", tenantId).in("email", part),
          svc.from("applications").select("email").eq("tenant_id", tenantId).is("deleted_at", null)
            .in("status", [...FINISHED_APPLICATION_STATUSES]).in("email", part),
          // An approved profile is a student: enrolled, no longer a lead. An archived profile
          // (050) is someone staff removed: never email them either.
          svc.from("profiles").select("email").eq("tenant_id", tenantId)
            .or("status.eq.approved,archived_at.not.is.null").in("email", part),
        ]);
        // Fail closed: if we cannot tell, we do not send.
        for (const r of [sup, apps, studs]) if (r.error) throw new Error(`drip stoppedEmails: ${r.error.message}`);
        for (const r of [sup.data, apps.data, studs.data] as { email: string | null }[][])
          for (const row of r ?? []) if (row.email) stop.add(row.email.toLowerCase());
      }
      return stop;
    },

    async claim(lead, step) {
      const { error } = await loose.from("drip_sends").insert({ tenant_id: lead.tenantId, lead_kind: lead.kind, lead_id: lead.id, step });
      if (!error) return true;
      if (error.code === "23505") return false; // unique violation: already claimed
      throw new Error(`drip claim: ${error.message}`);
    },

    async release(lead, step) {
      const { error } = await loose.from("drip_sends").delete().eq("lead_kind", lead.kind).eq("lead_id", lead.id).eq("step", step);
      if (error) console.error("[drip] release failed:", error.message);
    },
  };
}

/** Production wiring for the cron route. */
export async function runDripForDefaultTenant(now = new Date()): Promise<DripResult> {
  if (!dripEnabled()) return none("disabled"); // before touching the database
  if (!serviceConfigured()) return none("SUPABASE_SERVICE_ROLE_KEY unset");
  const slug = (process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ?? "main").trim().toLowerCase();
  const svc = createServiceClient();
  const { data: tenant, error } = await svc.from("tenants").select("id").eq("slug", slug).maybeSingle();
  if (error || !tenant) throw new Error(`drip: tenant ${slug} not found`);
  return runDrip({ store: supabaseStore(tenant.id), mail: sendDripEmail, now });
}
