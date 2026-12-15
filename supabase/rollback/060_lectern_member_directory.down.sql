-- 060_lectern_member_directory DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Roll back 061 first (otherwise students lose every other member's name), and
-- deploy the code revert first (pages embed member_directory).
begin;
set local lock_timeout = '5s';
drop view if exists lectern.member_directory;
notify pgrst, 'reload schema';
commit;
