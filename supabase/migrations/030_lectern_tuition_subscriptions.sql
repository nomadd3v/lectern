-- 030_lectern_tuition_subscriptions.sql
-- Monthly tuition plans (ADR-012, "Update 2026-09-06"). The prepay plans charge
-- once and live in `registration_payments`; the monthly plans are a PayArc
-- SUBSCRIPTION — a customer with a saved card, attached to a recurring plan —
-- and get their own record here.
--
-- WHY A SEPARATE TABLE, AND WHY NO PER-MONTH ROWS:
-- PayArc bills each cycle on its own schedule and we cannot observe those cycles.
-- `GET /v1/subscriptions/{id}` 404s (only the LIST is retrievable), webhooks are
-- unsigned with no signing ETA (PayArc, 2026-08-18), and the create response
-- carries no charge id. So this table records the AGREEMENT (which plan, which
-- PayArc ids, when it must stop) and never fabricates per-cycle payment rows for
-- charges we cannot verify. PayArc's own dashboard is the cycle-level ledger.
--
-- TERM ENFORCEMENT IS OURS. Probed against the sandbox 2026-09-06: PayArc
-- subscriptions run indefinitely. `cycles`, `end_date`, `no_of_payments` are all
-- accepted with a 201 and then silently ignored (`end_at` stays null), and
-- `cancel_at_period_end` PATCHes back to 0. A 1-year plan would therefore bill
-- forever. `ends_at` below is the stop date (start + `months` months) and the
-- sweep at app/api/payarc/subscription-sweep cancels anything past it. It is a
-- DATE, not a charge counter — we deliberately do not claim to know how many
-- charges actually landed.
--
-- ADR-002 (financial audit): never deletable in-app — no DELETE policy, no
-- soft_delete RPC branch, DELETE revoked from `authenticated`. Ending a
-- subscription is a status change here plus a PayArc-side cancel, never a delete
-- (PayArc's own DELETE /subscriptions/{id} destroys their record and is not used
-- by the app; it appears only in the certification teardown script).

create table lectern.tuition_subscriptions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references lectern.profiles (id) on delete cascade,
  -- one of lib/pricing.ts TUITION_PLANS ids with billing = 'monthly'
  plan_id text not null,
  monthly_rate_cents integer not null check (monthly_rate_cents >= 0),
  months integer not null check (months > 0),
  currency text not null default 'USD',
  -- pending: row opened, PayArc not yet confirmed (also the state we leave a
  -- subscription in when a call errors — see the payments.ts doctrine: an errored
  -- call may still have created the subscription, so never assert 'failed').
  status text not null default 'pending'
    check (status in ('pending', 'active', 'canceled', 'failed', 'completed')),
  payarc_customer_id text,
  payarc_plan_id text,
  payarc_subscription_id text,
  started_at timestamptz,
  -- the date the term is up; the sweep cancels at PayArc on/after this
  ends_at date,
  canceled_at timestamptz,
  -- free-text note for admin cancellations / sweep results
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index tuition_subscriptions_student_idx
  on lectern.tuition_subscriptions (student_id, created_at desc);
-- the sweep's query: everything still live whose term is up
create index tuition_subscriptions_due_idx
  on lectern.tuition_subscriptions (ends_at)
  where status = 'active' and deleted_at is null;

-- A student may hold ONE live subscription at a time (no double-billing).
create unique index tuition_subscriptions_one_active
  on lectern.tuition_subscriptions (student_id)
  where status in ('pending', 'active') and deleted_at is null;

alter table lectern.tuition_subscriptions enable row level security;

-- SELECT: own row, or admin. NOT is_staff() — instructors have no business
-- seeing financial records (same call as 018).
create policy tuition_subscriptions_select on lectern.tuition_subscriptions
  for select using (student_id = auth.uid() or lectern.is_admin());

-- INSERT: a student opens their own subscription as a 'pending' row. The rate
-- and term are re-derived server-side from lib/pricing.ts before PayArc is
-- called, so a spoofed amount here never reaches a charge.
create policy tuition_subscriptions_insert on lectern.tuition_subscriptions
  for insert with check (student_id = auth.uid() and status = 'pending');

-- UPDATE: admins only (manual reconciliation). The pending->active transition
-- and the sweep's active->completed are done by the server with the SERVICE
-- ROLE, which bypasses RLS — there is no self-serve path to 'active'.
create policy tuition_subscriptions_update_admin on lectern.tuition_subscriptions
  for update using (lectern.is_admin()) with check (lectern.is_admin());

-- No DELETE policy (ADR-002, financial audit); revoke the migration-001 default.
revoke delete on lectern.tuition_subscriptions from authenticated;

create trigger tuition_subscriptions_updated_at
  before update on lectern.tuition_subscriptions
  for each row execute function lectern.set_updated_at();
