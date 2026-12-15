-- 061_lectern_profiles_pii_staff_only.sql
-- Step 2 of 2 of the profiles PII fix (QA sweep 2026-12-10, product decision: "Hide from
-- non-staff"). Until now profiles_select let ANY approved member read every
-- approved profile row, email included (clause from 001, carried into 028). A
-- student JWT could list every classmate's and instructor's email via PostgREST.
--
-- New rule: a profiles row (and so its email) is readable by
--   * the user themself,
--   * admins (every row, as before),
--   * staff (admin + instructor): approved profiles and student profiles in any
--     status, which is exactly what instructors saw before (member clause +
--     028's staff-sees-students clause).
-- Students and other non-staff lose other people's rows; names/avatars stay
-- available to them through lectern.member_directory (060).
--
-- profiles_update is unchanged. Every row an updater may UPDATE (self, admin:
-- any, staff: students) is still SELECT-visible to that updater, so the
-- "UPDATE into a row you can't SELECT" trap cannot trigger.
-- Deploy order: 060 + the code switch to member_directory first, then this.
-- Rollback: supabase/rollback/061_lectern_profiles_pii_staff_only.down.sql.
drop policy profiles_select on lectern.profiles;
create policy profiles_select on lectern.profiles for select
  using (
    id = auth.uid()
    or lectern.is_admin()
    or (lectern.is_staff() and (status = 'approved' or role = 'student'))
  );

notify pgrst, 'reload schema';
