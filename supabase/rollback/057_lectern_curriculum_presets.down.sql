-- 057_lectern_curriculum_presets DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Discards the stored preset choices and every worksheet answer key. Deploy the code revert first.
begin;
set local lock_timeout = '5s';

drop table if exists lectern.assignment_answer_keys;
alter table lectern.tenants drop column if exists default_curriculum_preset;
alter table lectern.courses drop column if exists curriculum_preset;

notify pgrst, 'reload schema';
commit;
