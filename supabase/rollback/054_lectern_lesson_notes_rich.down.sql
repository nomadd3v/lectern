-- 054_lectern_lesson_notes_rich DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- DATA LOSS: discards the rich formatting of every note (body_md plain text is kept).
-- Deploy the code revert first (the lesson page and save action read/write this column).
begin;
set local lock_timeout = '5s';

alter table lectern.lesson_notes drop column if exists body_json;

notify pgrst, 'reload schema';
commit;
