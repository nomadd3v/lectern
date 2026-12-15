// Library module: pipeline data.
import "server-only";
import { requireAdmin } from "@/lib/auth";
import { buildPipeline, type PipelineInput, type PipelineRow } from "@/lib/pipeline";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { requireTenant } from "@/lib/tenant";

type Row = Record<string, unknown>;
type Res = { data: Row[] | null; error: { message: string; code?: string } | null };
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** True when the error means "migration 051 is not applied yet" (PostgREST 404 / PG undefined_table). */
export function isMissingTable(e: { message: string; code?: string } | null): boolean {
  if (!e) return false;
  return e.code === "PGRST205" || e.code === "42P01" || /pipeline_events/.test(e.message) && /(does not exist|schema cache|not find)/i.test(e.message);
}

/**
 * Everything /admin/pipeline and lib/actions/pipeline.ts need. Admin only. Reads through the
 * user-scoped client (RLS) except drip_sends, email_suppressions and announcement_sends, which
 * are service-role only: those carry an explicit tenant_id filter. Fails closed on any error
 * except a missing pipeline_events table (-> eventsReady false, empty log).
 */
export async function loadPipeline(): Promise<{ rows: PipelineRow[]; eventsReady: boolean }> {
  await requireAdmin();
  const tenant = await requireTenant();
  if (!serviceConfigured()) throw new Error("SUPABASE_SERVICE_ROLE_KEY unset");
  const supabase = await createClient();
  const db = supabase as unknown as { from(t: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const svc = createServiceClient() as unknown as { from(t: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any

  const [info, apps, profs, enrols, pays, events, drips, sup, ann] = (await Promise.all([
    db.from("info_requests").select("id, email, full_name, phone, source, created_at").is("deleted_at", null).limit(5000),
    db.from("applications").select("id, user_id, email, full_name, status, source, heard_about, answers, created_at, submitted_at, decided_at").is("deleted_at", null).limit(5000),
    db.from("profiles").select("id, email, full_name, role, status, archived_at, created_at").limit(5000),
    db.from("enrollments").select("student_id, status, created_at").limit(20000),
    db.from("registration_payments").select("student_id, status, paid_at, created_at").is("deleted_at", null).limit(20000),
    db.from("pipeline_events").select("email, kind, channel, note, occurred_at").is("deleted_at", null).order("occurred_at", { ascending: true }).order("created_at", { ascending: true }).limit(20000),
    svc.from("drip_sends").select("lead_kind, lead_id, step, sent_at").eq("tenant_id", tenant.id).limit(20000),
    svc.from("email_suppressions").select("email").eq("tenant_id", tenant.id).limit(20000),
    svc.from("announcement_sends").select("email, sent_at").eq("tenant_id", tenant.id).limit(20000),
  ])) as Res[];

  const eventsReady = !isMissingTable(events.error);
  const must = (r: Res, what: string): Row[] => {
    if (r.error) throw new Error(`pipeline ${what}: ${r.error.message}`); // fail closed
    return r.data ?? [];
  };
  const eventRows = eventsReady ? must(events, "pipeline_events") : [];

  const input: PipelineInput = {
    infoRequests: must(info, "info_requests").map((r) => ({
      id: String(r.id), email: str(r.email), fullName: str(r.full_name), phone: str(r.phone), source: str(r.source), createdAt: String(r.created_at),
    })),
    applications: must(apps, "applications").map((r) => {
      const ans = (r.answers ?? {}) as Record<string, unknown>;
      return {
        id: String(r.id), userId: str(r.user_id), email: str(r.email), fullName: str(r.full_name), status: String(r.status),
        source: str(r.source), heardAbout: str(r.heard_about), phone: str(ans.phone),
        createdAt: String(r.created_at), quickStartAt: str(ans.quickStartAt), submittedAt: str(r.submitted_at), decidedAt: str(r.decided_at),
      };
    }),
    profiles: must(profs, "profiles").map((r) => ({
      id: String(r.id), email: str(r.email), fullName: str(r.full_name), role: String(r.role), status: String(r.status),
      archivedAt: str(r.archived_at), createdAt: String(r.created_at),
    })),
    enrollments: must(enrols, "enrollments").map((r) => ({ studentId: String(r.student_id), status: String(r.status), createdAt: String(r.created_at) })),
    payments: must(pays, "registration_payments").map((r) => ({
      studentId: String(r.student_id), status: String(r.status), paidAt: str(r.paid_at), createdAt: String(r.created_at),
    })),
    dripSends: must(drips, "drip_sends").map((r) => ({ leadKind: String(r.lead_kind), leadId: String(r.lead_id), step: Number(r.step), sentAt: String(r.sent_at) })),
    suppressed: must(sup, "email_suppressions").map((r) => String(r.email)),
    announcementSends: must(ann, "announcement_sends").map((r) => ({ email: String(r.email), sentAt: String(r.sent_at) })),
    events: eventRows.map((r) => ({
      email: String(r.email), kind: String(r.kind), channel: str(r.channel), note: str(r.note), occurredAt: String(r.occurred_at),
    })),
  };
  return { rows: buildPipeline(input), eventsReady };
}
