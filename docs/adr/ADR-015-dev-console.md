# ADR-015 — Hidden /dev console

**Status:** Superseded — REMOVED 2026-12-08 (the owner: > "we have a hidden console on the seminary it needs to come down.. i forget to acess it so its worthless to me"). Page, AI console, dev actions and the cookie gate deleted; `/dev` is a hard 404 in `proxy.ts`. The `dev_ai_log` table (migration 020) is kept as an append-only audit record. `DEV_SECRET` is unused and can be removed from Vercel. Original text below for history.

## Context

We want a private operator page on the live app (Vercel, public internet) for
reading in-app feedback, quick config diagnostics, and cleaning up test data —
reachable only by the operator. The app holds real student PII, admissions
decisions, and payment rows, so the gate has to be genuinely tight.

**Constraint:** a public Vercel route cannot be restricted to "Tailscale
devices" by IP — tailnet devices reach public URLs over the public internet with
public IPs. So true network-level tailnet-only isn't possible on the Vercel
deployment. Chosen (the owner): a **secret-gated route**, hardened and layered under
admin auth.

## Decision

**Defense in depth — secret UNDER auth, never replacing it:**
- `proxy.ts` returns **404** on `/dev` when the signed cookie is absent/invalid —
  hides that the route exists (no login redirect, which would reveal it). `/dev`
  is deliberately NOT a public prefix.
- `?k=<DEV_SECRET>` is exchanged **once** for an httpOnly + Secure +
  SameSite=Strict cookie (value = HMAC of a fixed string under `DEV_SECRET`, so
  the raw secret never lives in the cookie), then a redirect to a clean `/dev`
  with `Referrer-Policy: no-referrer`. Constant-time compares. Web Crypto only
  (`lib/dev-gate.ts`) — proxy runs in the edge runtime.
- With the cookie, **normal auth applies**: the page `requireAdmin`, and every
  dev action re-verifies `requireAdmin` + re-checks the dev cookie.
- Secret hygiene: `?k=` would land in logs/history/Referer, so it's swapped for
  the cookie immediately and the page loads no external resources.

**Tools (this increment):**
- **Diagnostics** — env **presence booleans only** (never a secret's value).
- **Feedback reader** — the FAB feedback (admin RLS select).
- **Test-data cleanup** — hard-deletes an **explicit hardcoded ID allowlist**
  (`TEST_APPLICATION_IDS`), never an email/pattern (the test rows reuse real
  real admin accounts — a pattern purge could nuke real accounts).
  Typed `PURGE` confirm. Service role used ONLY for this deterministic, ID-scoped
  path.
- Feature-flags + AI-console cards are scaffold placeholders.

**Env:** `DEV_SECRET` (server, in Vercel + gitignored `.env.local`).

## AI ops console — BUILT (2026-07-23)

A browser prompt → Claude → real mutations, as a fallback when the operator can't
reach a device. Built per the safety invariants above:
- **Runs as the logged-in admin through the existing gated actions + RLS.** The
  whitelisted tool surface is: `list_applications` / `list_feedback` (read) and
  `decide_application` (calls `setApplicationStatus` — requireAdmin + emails +
  profile flip). Each tool re-invokes a gated server action; the AI never gets the
  service role, raw SQL, or a shell — so it can do nothing an admin couldn't do in
  the UI. (the owner confirmed: admin session AND the secret are both required — "good
  enough for now".)
- **Append-only audit log** (`dev_ai_log`, migration 020): prompt + every tool
  call (name/input/result) + who + when. ADR-002 posture (no DELETE).
- Reuses the prod `ANTHROPIC_API_KEY` (already present for the ingest features);
  model `claude-sonnet-5` (matches `lib/ai/anthropic.ts`). Manual tool loop
  (`lib/actions/dev-ai.ts`) — bounded to 8 turns — so each tool call is gated +
  audited. Built per the `claude-api` reference.
- Reachability: **public-secret** (same `/dev` gate), per the owner's choice. The
  tailnet-only option stays open if the tool surface later widens to
  higher-blast-radius mutations.
