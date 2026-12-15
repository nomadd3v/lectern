/**
 * Renders the three drip emails into one self-contained HTML page for copy approval.
 * Run: npx -y tsx scripts/drip-preview.ts <out.html>
 */
import { writeFileSync } from "node:fs";
import { DRIP_STEPS } from "../lib/drip";
import { renderDripEmail, renderWelcomeEmail } from "../lib/drip-render";

const out = process.argv[2];
if (!out) throw new Error("usage: tsx scripts/drip-preview.ts <out.html>");

const when = { 1: "Day 7 after the request", 2: "Day 14", 3: "Day 21" } as const;
const cards = DRIP_STEPS.map((step) => {
  const { subject, html } = renderDripEmail({
    step,
    firstName: "Jane",
    siteUrl: "https://lms.example.edu",
    unsubscribeUrl: "https://lms.example.edu/unsubscribe?t=EXAMPLE",
  });
  return `<section style="margin:0 0 40px"><h2 style="font:600 16px system-ui;margin:0 0 4px">Email ${step} of 3 · ${when[step]}</h2>
  <p style="font:14px system-ui;margin:0 0 10px;color:#444"><b>Subject:</b> ${subject}<br><b>From:</b> Example Seminary &lt;noreply@lms.example.edu&gt; · <b>Reply-To:</b> seminary@example.test</p>
  <iframe style="width:100%;height:720px;border:1px solid #ccc;border-radius:8px;background:#fff" srcdoc="${html.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></iframe></section>`;
}).join("\n");

writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><title>Example Seminary drip: copy preview</title></head>
<body style="max-width:680px;margin:32px auto;padding:0 16px;background:#fff;color:#111">
<h1 style="font:700 22px system-ui">Example Seminary weekly drip: copy for approval</h1>
<p style="font:14px system-ui;color:#444">Draft, DISABLED. Nothing has been sent. Sample name "Jane". Sent only to people who ticked the contact box on Request info or the start-application form and have not finished an application.</p>
${(() => { const w = renderWelcomeEmail({ firstName: "Jane", siteUrl: "https://lms.example.edu", unsubscribeUrl: "https://lms.example.edu/unsubscribe?t=EXAMPLE" });
  return `<section style="margin:0 0 40px"><h2 style="font:600 16px system-ui;margin:0 0 4px">Same-day email · right after a Request info form</h2>
  <p style="font:14px system-ui;margin:0 0 10px;color:#444"><b>Subject:</b> ${w.subject}<br><b>From:</b> Example Seminary &lt;noreply@lms.example.edu&gt; · <b>Reply-To:</b> seminary@example.test</p>
  <iframe style="width:100%;height:640px;border:1px solid #ccc;border-radius:8px;background:#fff" srcdoc="${w.html.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></iframe></section>`; })()}
${cards}</body></html>`);
