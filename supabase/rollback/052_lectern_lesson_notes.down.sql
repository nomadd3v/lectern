-- 052_lectern_lesson_notes DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- DATA LOSS: discards every student's private lesson notes (export first if the table has rows).
-- Deploy the code revert first (the lesson page reads this table, tolerating its absence).
begin;
set local lock_timeout = '5s';

drop table if exists lectern.lesson_notes;

notify pgrst, 'reload schema';
commit;
