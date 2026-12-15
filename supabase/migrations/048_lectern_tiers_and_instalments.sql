-- 048: course tiers (Live / Recorded), instalment payments, per-course billing switch,
-- and a guard on client-written payment rows. Owner decisions 2026-12-08.
-- Rollback: supabase/rollback/048_lectern_tiers_and_instalments.down.sql.
--
-- APPLY THIS BEFORE MERGING the code that depends on it. NOT YET APPLIED to any database.
-- After applying, regenerate lib/supabase/types.ts (`supabase gen types typescript`); the new
-- columns were hand-added there so typecheck passes.
--
-- Model: per course, LIVE $280 in full or 4 x $75 ($300); RECORDED $175 in full or 4 x $50
-- ($200). Each instalment unlocks the next four weeks of lessons. No registration fee.
-- The price sheet lives in lib/pricing.ts; the numbers in the insert guard below must match it
-- (lib/pricing.test.ts reads this file and checks).
--
-- Run first (read-only), to know what the index swap and backfill will see:
--   select student_id, course_id, count(*) from lectern.registration_payments
--    where kind='course' and status in ('pending','paid') and deleted_at is null
--    group by 1,2 having count(*) > 1;            -- must be empty (043 already enforces it)
--   select id, title, course_fee_cents from lectern.courses where course_fee_cents is not null;
--
-- ADR-002 posture: no table is added; no DELETE policy or grant is added or altered.
-- Legacy payment rows (plan/tier null) are never rewritten.

-- ── 1. Enrolment tier (null = legacy or not chosen) ──────────────────────────
alter table lectern.enrollments
  add column tier text check (tier in ('live', 'recorded'));

-- ── 2. Payment columns ───────────────────────────────────────────────────────
-- lessons_through is the cumulative lesson count unlocked once this instalment is paid
-- (4/8/12/16 normally; a mid-course Live joiner's first row covers every released week plus
-- the next block). Stamped at charge time by the server, so a later change never rewrites
-- history. admin_fee_cents is the instalment premium (the administrator's fee) stamped the
-- same way: 0 for pay-in-full.
alter table lectern.registration_payments
  add column tier text check (tier in ('live', 'recorded')),
  add column plan text check (plan in ('full', 'instalment')),
  add column instalment_no smallint check (instalment_no between 1 and 4),
  add column lessons_through smallint check (lessons_through > 0),
  add column admin_fee_cents integer not null default 0 check (admin_fee_cents >= 0);

-- plan = 'instalment' if and only if an instalment number is present.
alter table lectern.registration_payments
  add constraint registration_payments_plan_instalment_match
    check ((plan = 'instalment') = (instalment_no is not null));

-- ── 3. Per-course instalment uniqueness (replaces the one-row-per-course indexes) ─
drop index if exists lectern.registration_payments_one_paid_course;
drop index if exists lectern.registration_payments_one_open_course;

create unique index registration_payments_one_paid_course
  on lectern.registration_payments (student_id, course_id, (coalesce(instalment_no, 0)))
  where kind = 'course' and status = 'paid' and deleted_at is null;

create unique index registration_payments_one_open_course
  on lectern.registration_payments (student_id, course_id, (coalesce(instalment_no, 0)))
  where kind = 'course' and status in ('pending', 'paid') and deleted_at is null;

-- ── 4. Per-course billing switch (replaces reading course_fee_cents) ─────────
-- Amounts now come from the price sheet by tier and plan. course_fee_cents stays in place
-- (dropped in a later migration once nothing reads it) but is no longer read by the app.
alter table lectern.courses
  add column billing_enabled boolean not null default false;
update lectern.courses set billing_enabled = true where course_fee_cents is not null;

create or replace function lectern.guard_course_admin_columns() returns trigger
language plpgsql security invoker
set search_path = lectern, pg_temp
as $$
begin
  if auth.uid() is null or lectern.is_admin() then
    return new;
  end if;
  if new.course_fee_cents is distinct from old.course_fee_cents
     or new.billing_enabled is distinct from old.billing_enabled
     or new.instructor_id is distinct from old.instructor_id then
    raise exception 'only an admin can change a course fee, billing switch or instructor'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ── 5. Close the client-writable payment-row gap ─────────────────────────────
-- 018's insert policy lets a student insert a 'pending' row for themselves with ANY amount,
-- tier and payarc_order_id; the unauthenticated PayArc return route would then mark such a row
-- paid when PayArc reports that order id paid, without comparing amounts. For inserts by a
-- signed-in user (auth.uid() not null; service role and console pass untouched, as in 043):
--   * PayArc ids and paid_at are nulled, funded_by is forced to 'student';
--   * only course rows (registration is retired) with a tier and plan;
--   * pay-in-full must be exactly the sheet price with no admin fee; instalments carry a
--     number 1-4, an amount within the plan total and an admin fee within the plan premium.
-- Exact prorated amounts vary, so they are not enforced here; 'paid' is only reachable
-- through the service role after a server-priced charge.
create or replace function lectern.guard_payment_insert() returns trigger
language plpgsql security invoker
set search_path = lectern, pg_temp
as $$
declare
  full_cents integer;
  inst_total integer;
  premium integer;
begin
  if auth.uid() is null then
    return new;
  end if;
  new.payarc_order_id := null;
  new.payarc_charge_id := null;
  new.paid_at := null;
  new.funded_by := 'student';
  if new.kind <> 'course' then
    raise exception 'only course payments can be started from the app'
      using errcode = '42501';
  end if;
  if new.tier is null or new.plan is null then
    raise exception 'a course payment needs a tier and a plan' using errcode = '23514';
  end if;
  if new.tier = 'live' then
    full_cents := 28000; inst_total := 30000; premium := 2000;
  else
    full_cents := 17500; inst_total := 20000; premium := 2000;
  end if;
  if new.plan = 'full' then
    if new.amount_cents <> full_cents or new.admin_fee_cents <> 0 then
      raise exception 'pay-in-full must be the sheet price' using errcode = '23514';
    end if;
  else
    if new.amount_cents < 1 or new.amount_cents > inst_total
       or new.admin_fee_cents > premium then
      raise exception 'instalment amount is outside the plan' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists registration_payments_guard_insert on lectern.registration_payments;
create trigger registration_payments_guard_insert
  before insert on lectern.registration_payments
  for each row execute function lectern.guard_payment_insert();

-- The tier on an enrolment cannot be changed by a signed-in user once a paid payment row exists
-- for it (staff set it before first payment, or the service role writes it at checkout).
create or replace function lectern.guard_enrollment_tier() returns trigger
language plpgsql security invoker
set search_path = lectern, pg_temp
as $$
begin
  if auth.uid() is null or new.tier is not distinct from old.tier then
    return new;
  end if;
  if exists (
    select 1 from lectern.registration_payments p
     where p.student_id = old.student_id and p.course_id = old.course_id
       and p.kind = 'course' and p.status = 'paid' and p.deleted_at is null
  ) then
    raise exception 'the tier is locked once a payment has been made'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists enrollments_guard_tier on lectern.enrollments;
create trigger enrollments_guard_tier
  before update on lectern.enrollments
  for each row execute function lectern.guard_enrollment_tier();

revoke delete on lectern.registration_payments from authenticated;
