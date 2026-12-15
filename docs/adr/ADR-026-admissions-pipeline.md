# ADR-026 — Admissions pipeline (`/admin/pipeline`)

**Status:** Accepted (2026-12-09, the owner: "go"). Plan: `a design note (not included)`.

## Context
Staff could not see, in one place, what each lead actually did or what to do next. Facts were spread over
`info_requests`, `applications`, `profiles`, enrollments, payments and the drip logs.

## Decision
- **Stage is derived, never stored.** `lib/pipeline.ts` is a pure function (unit-tested). First match wins:
  Archived, Dropped, Enrolled, Paid, Accepted, Applied, Started, Asked for info, Signed up only. No SQL view:
  three inputs (`drip_sends`, `email_suppressions`, `announcement_sends`) are service-role only.
- **One row per person, keyed by `lower(trim(email))`**, merged across the tables (enrollments and payments
  hang off `profiles.id`). Refunded and soft-deleted payments never count as paid.
- **Reads** use the admin's own client (RLS) except the three service-only tables, read with an explicit
  `tenant_id` filter.
- **`pipeline_events` (051)** is the contact log: admin-only, append-only (ADR-002), keyed by email because
  info-request leads have no profile. It also carries archive/restore for people with no profile.
- **Apply link** is emailed only to people who already have an account. `applySignInUrl` calls
  `auth.admin.generateLink({type:"magiclink"})`, which for an address with no auth user would create an
  account; so info-only leads get call, text, mailto and copy-link actions only, never an email from here.
- The page works before 051 is applied (the log is empty and logging is off).

## Consequences
- Archiving an info-only lead hides them but does not stop the remaining drip mails: the drip stops only
  for archived profiles, unsubscribes and finished applications (`lib/drip-run.ts`, a live mailer, untouched).
- Rollback: revert the PR, then `supabase/rollback/051_lectern_pipeline_events.down.sql`.
