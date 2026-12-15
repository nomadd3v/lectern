# ADR-014 — Transactional email (Resend)

**Status:** Accepted (2026-07-23).

## Context

The app had no transactional email — only Supabase's built-in auth mail (magic
links). Application decisions were silent: Accept flipped the applicant to a
student and Reject marked them rejected, but the applicant was never notified
(the submit page promised a manual "follow up by email"). We want automatic,
branded notifications on the application lifecycle.

## Decision

**Provider: Resend** (best Next.js DX, generous free tier). Server-only client in
`lib/email.ts`.

**Sending identity: `noreply@lms.example.edu`** — a dedicated sending
**subdomain**, so transactional volume/reputation is isolated from the church's
regular `@example.edu` mail. `replyTo: user@example.test` on applicant
mail so replies reach a real person. Requires Resend domain verification
(SPF/DKIM/DMARC DNS at GoDaddy) before mail delivers — see Consequences.

**Emails wired (`lib/actions/applications.ts`):**
- `submitApplication` → **applicant** "we received your application" + **admins**
  "new application to review" (admin list = `profiles` where role=admin & approved,
  fetched via the service role since an applicant can't SELECT other profiles).
- `setApplicationStatus` → **applicant** accepted / rejected.

**Best-effort, never blocking.** Every send is wrapped so an email failure is
logged and swallowed — a submitted application or a recorded decision must never
fail because email is down or unconfigured. `emailConfigured()` is false without
`RESEND_API_KEY`, and `send()` is a silent no-op then (dev + pre-verification).

## Consequences

- Dep: `resend`. New: `lib/email.ts` (client + 4 templates). `applications.ts`
  wired at submit + decide.
- **Env: `RESEND_API_KEY`** (server) required to actually send; optional
  `EMAIL_FROM` overrides the from-address. Until the key is set + the domain is
  verified, everything works but no mail goes out.
- **Go-live steps (Resend + GoDaddy):** create a Resend API key; add
  `lms.example.edu` (or `send.…`) as a Resend domain; paste its SPF/DKIM
  (and DMARC) records into GoDaddy DNS; set `RESEND_API_KEY` in Vercel. Mirrors
  the payments/service-role gating pattern.
- Auth/magic-link emails still send via Supabase's own mail — out of scope here;
  could later route those through the same verified domain via Supabase SMTP.
