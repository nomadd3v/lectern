-- 061_lectern_profiles_pii_staff_only DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Restores the 028 profiles_select (members read all approved profiles, email included).
begin;
set local lock_timeout = '5s';
drop policy profiles_select on lectern.profiles;
create policy profiles_select on lectern.profiles for select
  using (
    id = auth.uid()
    or lectern.is_admin()
    or (lectern.member_role() is not null and status = 'approved')
    or (lectern.is_staff() and role = 'student')
  );
notify pgrst, 'reload schema';
commit;
