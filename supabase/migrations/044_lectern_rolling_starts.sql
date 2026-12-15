-- 044_lectern_rolling_starts.sql
-- Rolling starts. Students begin on ANY day
-- instead of a fixed term (product decision, 2026-12-01: "Anyone can start anytime, we just
-- hold them a week to advancing to the second class"), and each student's lessons
-- unlock week by week from their own start date. Pace is standard (1 lesson a week; also what NULL pace
-- means once start_on is set) or intensive (2 a week). The unlock arithmetic lives in lib/pacing.ts, not in SQL.
--
-- ADDITIVE ONLY: two nullable columns on enrollments. No table, policy, grant,
-- trigger or data change. NULL start_on means "no pacing": every published lesson
-- is visible exactly as before, so existing students (the OT Survey cohort, Field
-- Ed) keep all the access they have today.
--
-- ADR-002 posture (explicit): no new table; no DELETE policy or grant is added or
-- altered. The existing enrollments_update policy (course instructors and admins,
-- 001) already covers who may write these columns; students cannot update
-- enrollments.
--
-- Tenancy (039): enrollments already carries tenant_id plus the restrictive
-- tenant_isolation policy and composite FKs; new plain columns inherit all of it
-- and no definer RPC reads them. scripts/checks/tenancy-isolation.sh needs no
-- change (it only inserts course_id/student_id/tenant_id).
--
-- Pacing is NOT enforced by RLS (ADR-021): the app hides locked lessons, but a
-- student's session can still read published lesson rows. Accepted limit.
--
-- NOT YET APPLIED to any database. After applying, regenerate
-- lib/supabase/types.ts (`supabase gen types typescript`); the two columns were
-- hand-added there so typecheck passes.
--
-- Rollback (see supabase/rollback/044_lectern_rolling_starts.down.sql):
--   alter table lectern.enrollments drop column pace, drop column start_on;

alter table lectern.enrollments
  add column start_on date,
  add column pace text
    check (pace in ('standard', 'intensive'));
