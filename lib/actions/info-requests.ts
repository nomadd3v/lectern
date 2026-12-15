"use server";

/**
 * "Request info" (migration 041): the lightweight step before the full application.
 * Visitors are anonymous, so the write goes through the security-definer
 * submit_info_request RPC (same shape as record_link_hit), never a table INSERT.
 * Shape: honeypot -> zod safeParse -> RPC -> notify staff -> Meta Contact event.
 */
import { cookies, headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { staffNotifyEmails } from "@/lib/staff-notify";
import { getTenant } from "@/lib/tenant";
import { SITE_URL, sendMetaEvent } from "@/lib/meta-capi";
import { contactEventId } from "@/lib/meta-capi-payload";
import { SOURCE_COOKIE, parseSourceCookie } from "@/lib/tracked-links";
import { sendDripEmail, sendNewInfoRequestToAdmins } from "@/lib/email";
import { firstName, signUnsubscribeToken } from "@/lib/drip";
import { renderWelcomeEmail } from "@/lib/drip-render";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { infoRequestSchema, type InfoRequestState } from "@/lib/info-request";

export async function requestInfo(
  _prev: InfoRequestState,
  formData: FormData
): Promise<InfoRequestState> {
  // Honeypot: real people never see or fill this field. Pretend it worked, send nothing.
  if (String(formData.get("website") ?? "").trim()) {
    return { done: true, eventId: contactEventId(crypto.randomUUID()) };
  }

  const parsed = infoRequestSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    phone: formData.get("phone") ?? "",
    consent: formData.get("consent") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { fullName, email, phone } = parsed.data;

  // Per-IP cap here (the RPC sees the server's IP, not the visitor's); the RPC adds a
  // per-email cap that also holds against direct PostgREST calls.
  if (!(await rateLimit(`info:ip:${clientIp(await headers())}`, { limit: 10, windowSeconds: 3600 }, { failClosed: true }))) {
    return { error: "Too many requests. Please try again later, or email seminary@example.test." };
  }

  const source = parseSourceCookie((await cookies()).get(SOURCE_COOKIE)?.value);
  const eventId = contactEventId(crypto.randomUUID());

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_info_request", {
    p_full_name: fullName,
    p_email: email,
    p_phone: phone ?? undefined,
    p_source: source ?? undefined,
    p_consent: true,
    p_event_id: eventId,
  });
  if (error?.message?.includes("rate limited")) {
    return { error: "Too many requests. Please try again later, or email seminary@example.test." };
  }
  if (error) {
    console.error("[info-requests] rpc failed:", error.message);
    return { error: "Couldn't save that right now. Please try again, or email seminary@example.test." };
  }

  // Staff notice: same recipients as the quick-start lead notice (approved admins and
  // instructors of this tenant). Best-effort, never fails the visitor.
  try {
    const tenant = await getTenant();
    if (tenant && serviceConfigured()) {
      const svc = createServiceClient();
      await sendNewInfoRequestToAdmins(
        await staffNotifyEmails(svc, tenant),
        { name: fullName, email, phone, source }
      );
    }
  } catch (err) {
    console.error("[info-requests] notify failed:", err);
  }

  // Same-day "thanks for asking" email to the person. Best-effort, never fails the visitor.
  // Needs the unsubscribe secret (every marketing email carries a working unsubscribe link)
  // and skips anyone who has already unsubscribed.
  try {
    const tenant = await getTenant();
    const secret = process.env.DRIP_UNSUB_SECRET?.trim();
    if (tenant && secret && serviceConfigured()) {
      const svc = createServiceClient();
      const addr = email.trim().toLowerCase();
      const [{ data: row }, { data: stopped }] = await Promise.all([
        svc.from("info_requests").select("id").eq("tenant_id", tenant.id).eq("event_id", eventId).maybeSingle(),
        svc.from("email_suppressions").select("email").eq("tenant_id", tenant.id).eq("email", addr).maybeSingle(),
      ]);
      if (row && !stopped) {
        const t = encodeURIComponent(signUnsubscribeToken(row.id, secret));
        const unsubscribeUrl = `${SITE_URL}/unsubscribe?t=${t}`;
        const mail = renderWelcomeEmail({ firstName: firstName(fullName), siteUrl: SITE_URL, unsubscribeUrl });
        await sendDripEmail({ to: addr, ...mail, unsubscribeUrl, unsubscribePostUrl: `${SITE_URL}/api/unsubscribe?t=${t}` });
      }
    }
  } catch (err) {
    console.error("[info-requests] welcome email failed:", err);
  }

  // "Contact", not "Lead": Lead stays "application submitted".
  await sendMetaEvent({
    eventName: "Contact",
    eventId,
    eventSourceUrl: `${SITE_URL}/`,
    email,
  });

  return { done: true, eventId };
}
