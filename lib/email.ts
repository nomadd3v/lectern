// Library module: email.
import "server-only";
import { Resend } from "resend";
import { startTermLabel } from "@/lib/start-terms";

/**
 * Transactional email (ADR-014) via Resend. Degrades silently when unconfigured
 * (no RESEND_API_KEY) so application submit/decision never break in dev or before
 * the domain is verified. Sends are best-effort: a failure is logged, never thrown
 * into the user's action. From a verified sending subdomain (noreply@seminary.…).
 */

const KEY = process.env.RESEND_API_KEY;
const FROM = process.env.EMAIL_FROM ?? "Example Seminary <noreply@lms.example.edu>";
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

export function emailConfigured(): boolean {
  return Boolean(KEY);
}

/** Resolves true only when Resend accepted the message (callers that must not lose or double a send use it). */
async function send(opts: {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}): Promise<boolean> {
  if (!KEY) return false; // unconfigured — no-op (see ADR-014)
  try {
    const resend = new Resend(KEY);
    const { error } = await resend.emails.send({
      from: FROM,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      ...(opts.text ? { text: opts.text } : {}),
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
      ...(opts.headers ? { headers: opts.headers } : {}),
    });
    if (error) {
      console.error("[email] Resend error:", error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[email] send failed:", e);
    return false;
  }
}

function shell(heading: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f5f6f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2626;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e6e8e8;">
      <tr><td style="background:#8e44ad;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:700;">Example Seminary</td></tr>
      <tr><td style="padding:28px;">
        <h1 style="margin:0 0 16px;font-size:20px;">${heading}</h1>
        ${bodyHtml}
      </td></tr>
      <tr><td style="padding:18px 28px;border-top:1px solid #eee;color:#64706f;font-size:12px;">
        Example Church · 100 Main Street, Anytown, ST · example.edu
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
}

const btn = (href: string, label: string): string =>
  `<a href="${href}" style="display:inline-block;background:#8e44ad;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;">${label}</a>`;

const p = (text: string): string => `<p style="margin:0 0 14px;line-height:1.6;font-size:15px;">${text}</p>`;

export async function sendApplicationReceived(to: string, name: string): Promise<void> {
  await send({
    to,
    subject: "We received your Example Seminary application",
    html: shell(
      `Thanks, ${name}!`,
      p("We've received your application to Example Seminary. Our admissions team will review it and follow up with a decision by email.") +
        p("No action is needed from you right now. If you have questions, just reply to this email.")
    ),
    replyTo: "seminary@example.test",
  });
}

export async function sendApplicationAccepted(to: string, name: string): Promise<void> {
  await send({
    to,
    subject: "You've been accepted to Example Seminary 🎉",
    html: shell(
      `Congratulations, ${name}!`,
      p("You've been <strong>accepted</strong> into Example Seminary. We're excited to have you.") +
        p("Sign in to get started — your student access is now active.") +
        `<p style="margin:20px 0;">${btn(`${SITE_URL}/login`, "Sign in to get started")}</p>` +
        p(`Each course is $175 Recorded (or 4 payments of $50), which you can start today. Live classes with Pastor Rivera begin in March 2027 at $280 (or 4 payments of $75). Each payment unlocks the next four weeks of lessons. There is no registration fee, and every fee is non-refundable, including installments already paid. Live classes are recorded, and your questions and comments appear in the recording. You can pay by card any time on the <a href="${SITE_URL}/billing">Tuition &amp; Billing</a> page after signing in.`)
    ),
    replyTo: "seminary@example.test",
  });
}

// Follows /billing: while the external-payment fallback env var is set, link out to it;
// once it is removed (PayArc live), the link is the in-app card form.
const FALLBACK_PAYMENT_URL = process.env.NEXT_PUBLIC_PAYMENT_FALLBACK_URL ?? "";
const PAYMENT_URL = FALLBACK_PAYMENT_URL || `${SITE_URL}/billing`;
const PAYMENT_BLURB = FALLBACK_PAYMENT_URL
  ? "It's a secure payment form through the institution's existing giving platform. Once you've paid, you're all set — we'll confirm it on our end."
  : "Sign in and pay securely by card on the Tuition &amp; Billing page. Your payment is confirmed instantly.";

export async function sendPaymentLink(to: string, name: string): Promise<void> {
  await send({
    to,
    subject: "Example Seminary — your course payment link",
    html: shell(
      `Hi ${name},`,
      p("Congratulations again on your acceptance to Example Seminary! Here's your payment link. Choose Recorded ($175, or 4 payments of $50) to start today. Live ($280, or 4 payments of $75) opens in March 2027. All fees are non-refundable, including installments already paid.") +
        `<p style="margin:20px 0;">${btn(PAYMENT_URL, "Pay for your course")}</p>` +
        p(PAYMENT_BLURB) +
        p("You can also find this same payment button any time on the Tuition &amp; Billing page after signing in.") +
        p("If you have any trouble with the link or any questions at all, just reply to this email.")
    ),
    replyTo: "seminary@example.test",
  });
}

export async function sendApplicationRejected(to: string, name: string): Promise<void> {
  await send({
    to,
    subject: "An update on your Example Seminary application",
    html: shell(
      `Thank you, ${name}`,
      p("Thank you for your interest in Example Seminary and for the time you put into your application.") +
        p("After prayerful review, we're not able to offer you a place in the program at this time. This decision doesn't reflect your worth or calling, and we'd welcome you to apply again in the future.") +
        p("If you'd like to talk with someone, please reply to this email.")
    ),
    replyTo: "seminary@example.test",
  });
}

/**
 * Chase the documents an applicant couldn't produce at application time. Sent
 * automatically on submit when something is outstanding, and re-sendable by
 * admissions with a note when a file arrives wrong (unreadable scan, wrong
 * document). Deliberately warm: they have already applied, nothing is wrong.
 */
export async function sendDocumentsNeeded(
  to: string,
  name: string,
  missing: string[],
  note?: string
): Promise<void> {
  if (missing.length === 0) return;
  const list = `<ul style="margin:0 0 14px;padding-left:20px;line-height:1.7;font-size:15px;">${missing
    .map((m) => `<li>${m}</li>`)
    .join("")}</ul>`;
  await send({
    to,
    subject: "One more thing for your Example Seminary application",
    html: shell(
      `Thanks, ${name}!`,
      p("Your application is in and our admissions team can review it — nothing is wrong. We just still need the following before you can be enrolled in classes:") +
        list +
        (note ? p(`<strong>A note from admissions:</strong> ${note}`) : "") +
        p("Click below, and we'll email you a secure sign-in link that takes you straight to your application to upload it.") +
        `<p style="margin:20px 0;">${btn(`${SITE_URL}/apply?continue=1&email=${encodeURIComponent(to)}`, "Upload your document")}</p>` +
        p("If you don't have it handy, reply to this email and we'll help you sort it out.")
    ),
    replyTo: "seminary@example.test",
  });
}

export async function sendNewApplicationToAdmins(
  adminEmails: string[],
  applicant: { name: string; email: string; applicationId: string }
): Promise<void> {
  if (adminEmails.length === 0) return;
  await send({
    to: adminEmails,
    subject: `New seminary application — ${applicant.name}`,
    html: shell(
      "New application to review",
      p(`<strong>${applicant.name}</strong> (${applicant.email}) just submitted an application.`) +
        `<p style="margin:20px 0;">${btn(`${SITE_URL}/admin/applications/${applicant.applicationId}`, "Review application")}</p>`
    ),
  });
}

const esc = (v: string): string =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** Quick-start lead (the ad landing form): admissions hears about it immediately. */
export async function sendNewLeadToAdmins(
  adminEmails: string[],
  lead: {
    name: string;
    email: string;
    phone: string;
    startTerm: string;
    source: string | null;
    applicationId: string | null;
  }
): Promise<void> {
  if (adminEmails.length === 0) return;
  const rows = [
    ["Email", `<a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>`],
    ["Phone", lead.phone ? `<a href="tel:${esc(lead.phone)}">${esc(lead.phone)}</a>` : "not given"],
    ["Wants to start", esc(startTermLabel(lead.startTerm) ?? lead.startTerm)],
    ["Came from", esc(lead.source ?? "unknown")],
  ]
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64706f;">${k}</td><td style="padding:4px 0;">${v}</td></tr>`)
    .join("");
  await send({
    to: adminEmails,
    subject: `New seminary lead — ${lead.name}`,
    html: shell(
      "New interested student",
      p(`<strong>${esc(lead.name)}</strong> just started an application. They haven't finished the full form yet — a quick call or text helps.`) +
        `<table role="presentation" style="margin:0 0 16px;font-size:15px;">${rows}</table>` +
        (lead.applicationId
          ? `<p style="margin:20px 0;">${btn(`${SITE_URL}/admin/applications/${lead.applicationId}`, "Open in admissions")}</p>`
          : "")
    ),
    replyTo: lead.email,
  });
}

/** "Request info" submission (migration 041): admissions follows up by email/phone. */
export async function sendNewInfoRequestToAdmins(
  adminEmails: string[],
  req: { name: string; email: string; phone: string | null; source: string | null }
): Promise<void> {
  if (adminEmails.length === 0) return;
  const rows = [
    ["Email", `<a href="mailto:${esc(req.email)}">${esc(req.email)}</a>`],
    ["Phone", req.phone ? `<a href="tel:${esc(req.phone)}">${esc(req.phone)}</a>` : "not given"],
    ["Came from", esc(req.source ?? "unknown")],
  ]
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64706f;">${k}</td><td style="padding:4px 0;">${v}</td></tr>`)
    .join("");
  await send({
    to: adminEmails,
    subject: `Seminary info request — ${req.name}`,
    html: shell(
      "Someone asked for info",
      p(`<strong>${esc(req.name)}</strong> asked for more information about Example Seminary. They haven't started an application. They agreed to be contacted.`) +
        `<table role="presentation" style="margin:0 0 16px;font-size:15px;">${rows}</table>`
    ),
    replyTo: req.email,
  });
}

/** Quick-start applicant: thanks + a way back to the full application at any time. */
export async function sendFinishApplication(to: string, firstName: string, signInUrl?: string): Promise<void> {
  await send({
    to,
    subject: "Finish your Example Seminary application",
    html: shell(
      `Thanks, ${esc(firstName)}!`,
      p("We've got your details, and someone from Example Seminary will be in touch soon.") +
        p("The full application takes about 15 minutes. You can finish it any time from this link:") +
        `<p style="margin:20px 0;">${btn(signInUrl ?? `${SITE_URL}/apply?continue=1&email=${encodeURIComponent(to)}`, "Finish my application")}</p>` +
        p("Questions? Just reply to this email.")
    ),
    replyTo: "seminary@example.test",
  });
}

/** Help-button feedback (ADR-013b) → whoever maintains the LMS. */
export async function sendFeedbackNotice(
  to: string[],
  fb: {
    kind: string;
    message: string;
    pagePath: string | null;
    userAgent: string | null;
    authorName: string | null;
    authorEmail: string | null;
  }
): Promise<void> {
  if (to.length === 0) return;
  const label = fb.kind === "problem" ? "Problem" : fb.kind === "idea" ? "Idea" : "Question";
  const who = fb.authorName ?? fb.authorEmail ?? "A staff member";
  const rows = [
    ["From", fb.authorEmail ? `${esc(who)} &lt;<a href="mailto:${esc(fb.authorEmail)}">${esc(fb.authorEmail)}</a>&gt;` : esc(who)],
    ["Page", fb.pagePath ? `<a href="${SITE_URL}${esc(fb.pagePath)}">${esc(fb.pagePath)}</a>` : "unknown"],
    ["Device", esc(fb.userAgent ?? "unknown")],
  ]
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64706f;vertical-align:top;">${k}</td><td style="padding:4px 0;font-size:13px;">${v}</td></tr>`)
    .join("");
  await send({
    to,
    subject: `LMS ${label.toLowerCase()} from ${who}`,
    html: shell(
      `New ${label.toLowerCase()} from the help button`,
      `<div style="margin:0 0 16px;padding:14px 16px;background:#f7f3f9;border-radius:8px;font-size:15px;line-height:1.6;white-space:pre-wrap;">${esc(fb.message)}</div>` +
        `<table role="presentation" style="margin:0 0 8px;font-size:14px;">${rows}</table>`
    ),
    ...(fb.authorEmail ? { replyTo: fb.authorEmail } : {}),
  });
}

/**
 * One weekly drip email (ADR-023). Unlike the notices above this reports success, so the
 * runner only records a step as sent when Resend accepted it. Carries List-Unsubscribe and
 * List-Unsubscribe-Post (RFC 8058) so mail clients show their own one-click unsubscribe.
 * Reply-To: DRIP_REPLY_TO, else seminary@example.test.
 */
export async function sendDripEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl: string;
  unsubscribePostUrl: string;
}): Promise<boolean> {
  return send({
    to: opts.to,
    subject: opts.subject,
    html: opts.html,
    text: opts.text,
    replyTo: process.env.DRIP_REPLY_TO?.trim() || "seminary@example.test",
    headers: {
      "List-Unsubscribe": `<${opts.unsubscribePostUrl}>, <${opts.unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}
