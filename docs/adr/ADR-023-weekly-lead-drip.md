# ADR-023 — Weekly lead drip (Request info leads)

**Status:** Proposed (2026-12-03). Ships DISABLED; copy awaits the owner's approval.

## Context
Facebook-ad leads arrive via "Request info" (`info_requests`, migration 041) and the quick-start form.
Staff follow-up is unreliable, so a lead can go cold. the owner told the professor on 2026-12-01 he would add "a small
drip campaign that will email them like once a week for a couple weeks."

## Decision
- **Who:** `info_requests` rows (explicit consent tick) AND every quick-start draft application. Update
  2026-12-05 (the owner: "Everyone who filled out the quick form agreed to be contacted. That's the point of the
  form"): the optional checkbox is gone; the form carries a notice instead and sending it is the agreement. One drip per email address; the earliest lead owns the schedule.
- **What:** 3 emails at day 7 / 14 / 21 after `created_at` (`lib/drip.ts`, copy in `lib/drip-render.ts`).
- **Stops:** unsubscribe (`email_suppressions`, keyed by email), a submitted/accepted/rejected application for
  that email, or an approved profile (a student). A `draft` application does not stop it.
- **Mechanism:** Vercel Cron, daily, `GET /api/cron/drip` (`CRON_SECRET` bearer), sends via the existing Resend
  sender (`lib/email.ts`). No new vendor.
- **Idempotency:** `drip_sends` unique `(lead_kind, lead_id, step)`. The runner inserts the claim BEFORE sending and
  deletes it if the send fails. At most once per step; a failed send retries next run (inside a 3-day grace).
- **No backfill, by construction:** a step is sent only inside `[due, due + 3 days]`, and only for leads created
  on or after `DRIP_SINCE`. Enabling later never floods old leads.
- **Compliance:** every mail has a one-click unsubscribe link (`/unsubscribe?t=`, opening it unsubscribes; also
  RFC 8058 `List-Unsubscribe-Post` -> `POST /api/unsubscribe`), the church postal address, and honest subjects.
  Token = HMAC of the lead id (`DRIP_UNSUB_SECRET`), no expiry.

## Env
| Var | Meaning |
|---|---|
| `DRIP_ENABLED` | `1`/`true` turns it on. Unset = off (the cron route answers `disabled` and reads nothing). |
| `DRIP_SINCE` | ISO date. Leads created before it are never mailed. Required when enabled. |
| `DRIP_UNSUB_SECRET` | HMAC secret for unsubscribe links. Required when enabled. |
| `DRIP_REPLY_TO` | Optional. Default `user@example.test` (the one seminary address; other applicant mail also uses it). |
| `CRON_SECRET` | Authorizes the cron route (Vercel sets it when crons are deployed; verify). |

## Go-live
Apply migration 045 (see SUPABASE-REGISTRY), regenerate types, set the env vars above in Vercel, confirm the
privacy page wording, then set `DRIP_ENABLED=1`. To stop: unset it.
