-- 036_lectern_course_payments.sql
-- Online-first pricing (decided 2026-11-05): $99 registration once per academic
-- year (period key like '2026-27') and $240 per course, paid before the course
-- starts. Both non-refundable. Monthly plans / prepay / discount are retired.
--
-- registration_payments gains:
--   * kind 'course' (legacy 'tuition' stays allowed so old rows remain valid)
--   * course_id  -- the course a 'course' payment buys (nullable FK)
--   * terms_accepted_at -- when the payer ticked the non-refundable checkbox
--   * a unique index: one PAID row per (student, course) for kind = 'course'
--
-- ADR-002 posture is unchanged and explicit: payments are NEVER deletable. No
-- DELETE policy exists and DELETE stays revoked from `authenticated` (018). The
-- FK below is ON DELETE RESTRICT so a (console-only) hard delete of a course
-- cannot silently erase payment history either; courses are soft-deleted anyway.
--
-- NOT YET APPLIED to any database. After applying, regenerate
-- lib/supabase/types.ts (`supabase gen types typescript`).

alter table lectern.registration_payments
  drop constraint registration_payments_kind_check,
  add constraint registration_payments_kind_check
    check (kind in ('registration', 'tuition', 'course'));

alter table lectern.registration_payments
  add column course_id uuid references lectern.courses (id) on delete restrict,
  add column terms_accepted_at timestamptz;

-- A 'course' payment must name its course; other kinds must not.
alter table lectern.registration_payments
  add constraint registration_payments_course_id_matches_kind
    check ((kind = 'course') = (course_id is not null));

create index registration_payments_course_idx
  on lectern.registration_payments (course_id)
  where course_id is not null;

-- One PAID course fee per student per course (prevents double-charge).
create unique index registration_payments_one_paid_course
  on lectern.registration_payments (student_id, course_id)
  where kind = 'course' and status = 'paid' and deleted_at is null;

-- RLS is unchanged (018 + 035): student INSERTs their own 'pending' row, only
-- admins/service role advance it, no DELETE policy. Restated so the posture is
-- explicit in this migration:
revoke delete on lectern.registration_payments from authenticated;

-- Backfill: registration rows were keyed by calendar year ('2026'). Those
-- payments were for the fall 2026 start (Aug 2026 - Jul 2027), so re-key them to
-- the academic-year period '2026-27' (lib/pricing.ts academicYearKey). Tuition
-- rows are deliberately left alone.
-- Collision check: the only unique index on registration periods is
-- registration_payments_one_paid_reg (student_id, period) WHERE kind =
-- 'registration' AND status = 'paid'. Rows keyed '2026' were already unique per
-- student under that index, and no '2026-27' registration rows exist before this
-- migration, so the rename cannot collide. (Refunded rows are outside the
-- partial index.)
update lectern.registration_payments
   set period = '2026-27'
 where kind = 'registration'
   and period = '2026';

-- Per-course online fee. NULL = this course has NO online course fee (nobody is
-- billed for it on /billing). Deliberately NOT backfilled: every existing course
-- stays NULL so students already enrolled and paid by cash/check/old plans in
-- courses in progress (Field Ed, Hermeneutics) are not shown a new charge. An
-- admin opts a course in from its settings page (pre-filled with $240).
alter table lectern.courses
  add column course_fee_cents integer
    check (course_fee_cents is null or course_fee_cents > 0);
