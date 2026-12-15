-- 058_lectern_fillable_worksheets DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Discards every student worksheet draft and the stored forms and machine keys. Existing submissions
-- rows are untouched. Take a backup of worksheet_responses first, and deploy the code revert first.
begin;
set local lock_timeout = '5s';

drop function if exists lectern.restart_worksheet(uuid);
drop function if exists lectern.submit_worksheet(uuid, text);
drop table if exists lectern.worksheet_responses;
alter table lectern.assignment_answer_keys drop column if exists key_json;
alter table lectern.assignments drop column if exists worksheet_form;

notify pgrst, 'reload schema';
commit;
