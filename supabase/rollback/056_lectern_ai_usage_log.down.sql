-- 056_lectern_ai_usage_log DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Discards AI usage counters only. Deploy the code revert first (the spend guard reads this
-- table and fails closed when it is missing).
begin;
set local lock_timeout = '5s';

drop function if exists lectern.ai_calls_last_24h();
drop table if exists lectern.ai_usage_log;

notify pgrst, 'reload schema';
commit;
