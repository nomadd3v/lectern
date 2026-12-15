-- 018_lectern_registration_payments.sql
-- Payment records for the registration fee + tuition plans (ADR-012). Payments
-- settle via PayArc HOSTED CHECKOUT or the embedded-fields rail — embedded was
-- blocked when this migration was written, but PayArc resolved the support ticket (a
-- missed account configuration on their side) and direct tokenization has worked
-- since 2026-07-28 (tokenize/authorize/capture/refund confirmed live). For the
-- hosted rail a row is created 'pending' when checkout starts and flipped to
-- 'paid' ONLY by the server after an authenticated re-fetch of the order from
-- PayArc (webhooks are still unsigned — never trusted). The student can never
-- set 'paid' themselves.
--
-- ADR-002 (financial audit): payments are NEVER deletable in-app — no DELETE
-- policy, no soft_delete RPC branch, and DELETE is revoked from `authenticated`.
-- Corrections/refunds are recorded as status changes (admin) or console-only.

create table lectern.registration_payments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references lectern.profiles (id) on delete cascade,
  kind text not null check (kind in ('registration', 'tuition')),
  -- tuition only: one of lib/pricing.ts TUITION_PLANS ids; null for registration
  plan_id text,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD',
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'refunded')),
  -- academic year the payment applies to, e.g. '2026'
  period text,
  payarc_order_id text,
  payarc_charge_id text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index registration_payments_student_idx
  on lectern.registration_payments (student_id, created_at desc);
create index registration_payments_order_idx
  on lectern.registration_payments (payarc_order_id);

-- One PAID registration per student per academic period (prevents double-charge).
create unique index registration_payments_one_paid_reg
  on lectern.registration_payments (student_id, period)
  where kind = 'registration' and status = 'paid' and deleted_at is null;

alter table lectern.registration_payments enable row level security;

-- SELECT: the student sees their own payments; admins see all. NOT is_staff() —
-- instructors have no business seeing financial records.
create policy registration_payments_select on lectern.registration_payments
  for select using (student_id = auth.uid() or lectern.is_admin());

-- INSERT: a student opens their own checkout as a 'pending' row. Amount/plan are
-- re-derived server-side from lib/pricing.ts before the PayArc order is created,
-- so a spoofed amount here never reaches a charge.
create policy registration_payments_insert on lectern.registration_payments
  for insert with check (student_id = auth.uid() and status = 'pending');

-- UPDATE: admins only (manual reconciliation / refund marking). The automated
-- pending->paid transition is done by the server with the SERVICE ROLE after it
-- re-fetches PayArc — it bypasses RLS, so no student/self-serve UPDATE exists.
create policy registration_payments_update_admin on lectern.registration_payments
  for update using (lectern.is_admin()) with check (lectern.is_admin());

-- No DELETE policy (ADR-002, financial audit); revoke the migration-001 default.
revoke delete on lectern.registration_payments from authenticated;

create trigger registration_payments_updated_at
  before update on lectern.registration_payments
  for each row execute function lectern.set_updated_at();
