-- 051_lectern_pipeline_events DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- DATA LOSS: discards the contact log and lead archive flags (staff notes only; export first
-- if the table has rows). Deploy the code revert first (the page reads this table, tolerating
-- its absence).
begin;
set local lock_timeout = '5s';

drop table if exists lectern.pipeline_events;

notify pgrst, 'reload schema';
commit;
