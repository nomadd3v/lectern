"use server";

// Admissions pipeline actions (ADR-026). Every action: requireAdmin -> zod -> act -> revalidate.
// Nothing here mails a person except sendApplyLink, which only reaches someone who already has an
// account (stage Started) and is rate limited to one send per address per 12 hours.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { applySignInUrl } from "@/lib/apply-link";
import { requireAdmin } from "@/lib/auth";
import { firstName } from "@/lib/drip";
import { sendFinishApplication } from "@/lib/email";
import { loadPipeline } from "@/lib/pipeline-data";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { requireTenant } from "@/lib/tenant";

export type PipelineState = { error: string } | { ok: string } | null;

const PATH = "/admin/pipeline";
const emailSchema = z.string().trim().toLowerCase().min(5).max(254).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email address");
const CHANNELS = ["call", "text", "email", "in_person", "other"] as const;

const contactSchema = z.object({
  email: emailSchema,
  channel: z.enum(CHANNELS),
  note: z.string().trim().max(500, "Keep the note under 500 characters").optional(),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

type EventInsert = { email: string; kind: string; channel?: string; note?: string; occurredAt?: string };

/** Insert one pipeline_events row as the signed-in admin (RLS also requires created_by = auth.uid()). */
async function insertEvent(adminId: string, tenantId: string, e: EventInsert): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.from("pipeline_events").insert({
    tenant_id: tenantId,
    created_by: adminId,
    email: e.email,
    kind: e.kind,
    channel: e.channel ?? null,
    note: e.note || null,
    ...(e.occurredAt ? { occurred_at: e.occurredAt } : {}),
  });
  return error ? error.message : null;
}

export async function logContact(_prev: PipelineState, formData: FormData): Promise<PipelineState> {
  const admin = await requireAdmin();
  const parsed = contactSchema.safeParse({
    email: formData.get("email"),
    channel: formData.get("channel"),
    note: formData.get("note") || undefined,
    occurredOn: formData.get("occurredOn") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  let occurredAt: string | undefined;
  if (parsed.data.occurredOn) {
    const d = new Date(`${parsed.data.occurredOn}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return { error: "That date is not valid" };
    if (d.getTime() > Date.now() + 14 * 3600 * 1000) return { error: "The date cannot be in the future" };
    occurredAt = d.toISOString();
  }
  const tenant = await requireTenant();
  const err = await insertEvent(admin.id, tenant.id, {
    email: parsed.data.email, kind: "contacted", channel: parsed.data.channel, note: parsed.data.note, occurredAt,
  });
  if (err) {
    console.error("[pipeline] logContact failed:", err);
    return { error: "Could not save that. Try again." };
  }
  revalidatePath(PATH);
  return { ok: "Saved" };
}

export async function sendApplyLink(_prev: PipelineState, formData: FormData): Promise<PipelineState> {
  const admin = await requireAdmin();
  const parsed = z.object({ email: emailSchema }).safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { email } = parsed.data;

  // Reload the person server-side: never trust the stage the browser thinks it saw.
  const { rows, eventsReady } = await loadPipeline();
  const row = rows.find((r) => r.email === email);
  if (!row) return { error: "That person was not found." };
  if (row.stage !== "started" || !row.profileId)
    return { error: "An apply link can only be emailed to someone who has already started an application." };
  if (row.internal) return { error: "That is a test or staff account." };
  if (row.emails.unsubscribed) return { error: "That person has unsubscribed from email." };
  if (!eventsReady) return { error: "The contact log is not set up yet, so nothing was sent." };

  const allowed = await rateLimit(`pipeline:applylink:${email}`, { limit: 1, windowSeconds: 12 * 3600 }, { failClosed: true });
  if (!allowed) return { error: "An apply link was already sent to this address in the last 12 hours." };

  const tenant = await requireTenant();
  const svc = createServiceClient();
  await sendFinishApplication(email, firstName(row.name), await applySignInUrl(svc, email, tenant.slug));
  const err = await insertEvent(admin.id, tenant.id, { email, kind: "apply_link_sent", channel: "email" });
  revalidatePath(PATH);
  if (err) {
    console.error("[pipeline] apply_link_sent log failed:", err);
    return { error: "The email was sent but could not be logged." };
  }
  return { ok: "Apply link sent" };
}

async function leadEvent(kind: "lead_archived" | "lead_restored", formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const parsed = z.object({ email: emailSchema }).safeParse({ email: formData.get("email") });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  const { rows, eventsReady } = await loadPipeline();
  if (!eventsReady) throw new Error("The contact log is not set up yet");
  const row = rows.find((r) => r.email === parsed.data.email);
  if (!row) throw new Error("That person was not found");
  if (row.profileId) throw new Error("That person has an account: archive them from Users");
  if (kind === "lead_archived" && row.stage === "archived") throw new Error("Already archived");
  if (kind === "lead_restored" && row.stage !== "archived") throw new Error("Not archived");
  const err = await insertEvent(admin.id, (await requireTenant()).id, { email: row.email, kind });
  if (err) throw new Error("Could not save that");
  revalidatePath(PATH);
}

/** Archive someone with no profile (an info-only lead). Hides them; does not stop the weekly drip mails. */
export async function archiveLead(formData: FormData): Promise<void> {
  await leadEvent("lead_archived", formData);
}

export async function restoreLead(formData: FormData): Promise<void> {
  await leadEvent("lead_restored", formData);
}
