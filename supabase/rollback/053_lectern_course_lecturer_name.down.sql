-- 053_lectern_course_lecturer_name DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Discards the lecturer names (display-only). Deploy the code revert first (pages select this column).
begin;
set local lock_timeout = '5s';

alter table lectern.courses drop column if exists lecturer_name;

notify pgrst, 'reload schema';
commit;
