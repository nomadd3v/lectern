import type { DripStep } from "@/lib/drip";

/**
 * Copy and HTML for the three drip emails. Pure (no env, no I/O) so the same code
 * renders the live mail, the unit tests and the HTML preview a reviewer approves.
 *
 * Every fact below is lifted from the live site (app/page.tsx, app/apply/page.tsx,
 * app/program/page.tsx): Recorded from today ($175 per course), Live classes with Pastor Rivera from March 2027
 * ($280, in the room or on Zoom), 16-week courses, four installments available, no
 * registration fee, certificate of completion, not accredited. Nothing here may claim more
 * than the site does. Do not imply a live class runs before March 2027.
 *
 * Education (owner decision 2026-12-08): no diploma or GED is REQUIRED. The advisory
 * "No diploma is required. Some of the reading is advanced and may be difficult without a
 * high-school reading level." is allowed; stating an education requirement is not.
 */

export const CHURCH_ADDRESS = "Example Church, 100 Main Street, Anytown, ST 00000";

type Block = { p: string } | { cta: string };

export type DripCopy = {
  subject: string;
  /** Short line mail clients show next to the subject. */
  preheader: string;
  /** `{{name}}` is replaced by the escaped first name; links by the renderer. */
  blocks: Block[];
};

export const DRIP_COPY: Record<DripStep, DripCopy> = {
  1: {
    subject: "How Example Seminary works",
    preheader: "Start today, Recorded, 16 weeks a course.",
    blocks: [
      { p: "Hi {{name}}," },
      { p: "You asked us about Example Seminary last week, so here is a short note on how it works." },
      { p: "<strong>Start today, Recorded, $175.</strong> Recorded lets you start any day, with a new lesson unlocking each week. Each course runs 16 weeks. Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom), $280." },
      { p: "<strong>Live classes are recorded.</strong> Once Live begins in March 2027, a missed class is made up by watching the recording, and questions and comments from the room are part of the recording." },
      { p: "If you would like to begin, the first step takes under a minute." },
      { cta: "Start my application" },
      { p: "Have a question first? Just reply to this email and we will answer." },
    ],
  },
  2: {
    subject: "What the core programme looks like",
    preheader: "Five core courses, live or recorded.",
    blocks: [
      { p: "Hi {{name}}," },
      { p: "Here is what you would actually study. The core programme has five courses, taken in this order: Hermeneutics, Homiletics, Church History, Old Testament Survey and New Testament Survey. Finish all five and you earn a diploma." },
      { p: "Each course is 16 weeks with one two-hour live class a week, and every class is recorded. Plan on another 2 to 4 hours of reading a week; worksheets are optional. Your grade is an open-book midterm (30%), an open-book final (40%) and participation (30%), and you need 70% to pass." },
      { p: "No diploma is required. Some of the reading is advanced and may be difficult without a high-school reading level." },
      { p: "Students who complete and pass a course receive a certificate of completion." },
      { p: "You can read about each course on the program page." },
      { cta: "See the courses" },
      { p: "Questions? Reply to this email and we will help." },
    ],
  },
  3: {
    subject: "Ready when you are",
    preheader: "What you get, what it costs, and how to begin.",
    blocks: [
      { p: "Hi {{name}}," },
      { p: "This is the last note in this short series, so here is Example Seminary in one place." },
      { p: "<strong>Who it is for:</strong> anyone who wants to know the Bible well and be effective in sharing the Gospel and making disciples." },
      { p: "<strong>What you get:</strong> five core courses, a new lesson each week, and a certificate for every course you complete and pass." },
      { p: "<strong>What it costs:</strong> Recorded, which you can start today, is $175 per course, or 4 payments of $50 ($200). Live classes with Pastor Rivera begin in March 2027 at $280, or 4 payments of $75 ($300). There is no registration fee, and every fee is non-refundable. Textbooks are bought separately. It is a certificate program and is not currently accredited." },
      { p: "Begin whenever you are ready." },
      { cta: "Start my application" },
      { p: "We would love to have you. If you have a question, reply and ask." },
    ],
  },
};

/**
 * Sent once, right after a "Request info" form is submitted. Not a drip
 * step: the weekly emails still start a week later. Same facts as the drip, same footer.
 */
export const WELCOME_COPY: DripCopy = {
  subject: "Thanks for asking about Example Seminary",
  preheader: "Here is how it works, and how to start.",
  blocks: [
    { p: "Hi {{name}}," },
    { p: "Thanks for asking about Example Seminary. Here is the short version." },
    { p: "<strong>Start today, Recorded.</strong> Take the course Recorded and watch whenever it suits you. Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom), and every live class is recorded." },
    { p: "<strong>Recorded is $175 per course</strong> (or 4 payments of $50), <strong>Live (from March 2027) is $280</strong> (or 4 payments of $75), and there is no registration fee. Each course runs 16 weeks, and you earn a certificate for every course you complete and pass." },
    { cta: "See the courses" },
    { p: 'When you are ready, <a href="{{apply}}" style="color:#8e44ad;font-weight:600;">starting your application</a> takes under a minute.' },
    { p: "Have a question? Just reply to this email and a real person will answer." },
  ],
};

/**
 * Sent once, a few hours after a quick start that is still a draft (product decision, 2026-12-07:
 * "a reminder to finish"). The button is a fresh sign-in link straight back into the form.
 */
export const FINISH_REMINDER_COPY: DripCopy = {
  subject: "Your Example Seminary application is saved",
  preheader: "Pick up where you left off. It takes about 15 minutes.",
  blocks: [
    { p: "Hi {{name}}," },
    { p: "Thanks for starting your application to Example Seminary today. We saved what you entered, so you can pick up right where you left off." },
    { p: "The rest of the application takes about 15 minutes. You can take classes live, in the room or on Zoom, or recorded on your own schedule." },
    { cta: "Finish my application" },
    { p: "Stuck on something, or have a question first? Just reply to this email and a real person will answer." },
  ],
};

export const esc = (v: string): string =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

const BTN =
  "display:inline-block;background:#8e44ad;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;";
const P = "margin:0 0 14px;line-height:1.6;font-size:15px;";

export type DripRenderInput = {
  step: DripStep;
  firstName: string;
  siteUrl: string;
  unsubscribeUrl: string;
};

/** Where the call-to-action button points for each step. */
export function ctaUrl(step: DripStep, siteUrl: string): string {
  return step === 2 ? `${siteUrl}/program` : `${siteUrl}/apply`;
}

export function renderDripEmail(input: DripRenderInput): { subject: string; html: string; text: string } {
  return renderCopy(DRIP_COPY[input.step], ctaUrl(input.step, input.siteUrl), input);
}

/** The same-day "thanks for asking" email. Its button goes to the program page. */
export function renderWelcomeEmail(input: Omit<DripRenderInput, "step">): { subject: string; html: string; text: string } {
  return renderCopy(WELCOME_COPY, `${input.siteUrl}/program`, input);
}

const APPLICANT_REASON = "You are getting this because you started an application to Example Seminary.";

/** `finishUrl` is the sign-in link back into the application (built by lib/apply-link.ts). */
export function renderFinishReminderEmail(
  input: Omit<DripRenderInput, "step"> & { finishUrl: string }
): { subject: string; html: string; text: string } {
  return renderCopy(FINISH_REMINDER_COPY, input.finishUrl, input, APPLICANT_REASON);
}

/**
 * One-time restructure announcement (owner-approved wording, 2026-12-08). Built, never sent
 * by the build agent: it goes out only through scripts/send-restructure-announcement.ts,
 * after the new prices are live.
 */
export const ANNOUNCEMENT_COPY: DripCopy = {
  subject: "Example Seminary has been restructured",
  preheader: "More ways to take a course, and new pricing.",
  blocks: [
    { p: "Hi {{name}}," },
    { p: "We have restructured Example Seminary to make it available to more students, and we have restructured the pricing to match. Here is what changed." },
    { p: "<strong>Start today, Recorded.</strong> Recorded lets you watch on your own schedule. Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom). Each course now runs 16 weeks." },
    { p: "<strong>New pricing.</strong> Recorded is $175 per course, or 4 payments of $50. Live, from March 2027, is $280 per course, or 4 payments of $75. The $99 yearly registration fee is gone." },
    { p: "<strong>Lighter course work.</strong> Each course has an open-book midterm and final, one short paper and class discussion." },
    { p: "If you have already paid, everything you paid for stays yours." },
    { cta: "See the courses" },
    { p: "Questions? Reply to this email and a real person will answer." },
  ],
};

const ANNOUNCEMENT_REASON =
  "You are getting this one-time update because you asked about, applied to, or study at Example Seminary.";

/** The one-time restructure announcement. Its button goes to the program page. */
export function renderAnnouncementEmail(
  input: Omit<DripRenderInput, "step">
): { subject: string; html: string; text: string } {
  return renderCopy(ANNOUNCEMENT_COPY, `${input.siteUrl}/program`, input, ANNOUNCEMENT_REASON);
}

function renderCopy(
  copy: DripCopy,
  cta: string,
  input: Omit<DripRenderInput, "step">,
  reason = "You are getting this because you asked for information about Example Seminary and agreed to hear from us."
): { subject: string; html: string; text: string } {
  const name = input.firstName.trim() ? esc(input.firstName.trim()) : "there";
  const apply = `${input.siteUrl}/apply`;

  const body = copy.blocks
    .map((b) =>
      "p" in b
        ? `<p style="${P}">${b.p.replaceAll("{{name}}", name).replaceAll("{{apply}}", apply)}</p>`
        : `<p style="margin:20px 0;"><a href="${cta}" style="${BTN}">${b.cta}</a></p>`
    )
    .join("\n        ");

  const html = `<!doctype html><html><body style="margin:0;background:#f5f6f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2626;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(copy.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e6e8e8;">
      <tr><td style="background:#8e44ad;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:700;">Example Seminary</td></tr>
      <tr><td style="padding:28px;">
        ${body}
        <p style="margin:24px 0 0;line-height:1.6;font-size:15px;">Example Seminary</p>
      </td></tr>
      <tr><td style="padding:18px 28px;border-top:1px solid #eee;color:#64706f;font-size:12px;line-height:1.6;">
        ${esc(reason)}<br>
        ${esc(CHURCH_ADDRESS)}<br>
        <a href="${input.unsubscribeUrl}" style="color:#64706f;">Unsubscribe</a> and we will not email you again.
      </td></tr>
    </table>
  </td></tr></table></body></html>`;

  const text =
    copy.blocks
      .map((b) =>
        "p" in b
          ? b.p.replaceAll("{{name}}", input.firstName.trim() || "there").replace(/<[^>]+>/g, "").replace("starting your application", `starting your application (${apply})`)
          : `${b.cta}: ${cta}`
      )
      .join("\n\n") +
    `\n\nExample Seminary\n\n--\n${reason}\n${CHURCH_ADDRESS}\nUnsubscribe: ${input.unsubscribeUrl}\n`;

  return { subject: copy.subject, html, text };
}
