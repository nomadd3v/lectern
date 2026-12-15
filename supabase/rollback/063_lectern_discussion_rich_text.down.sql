-- 063_lectern_discussion_rich_text DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- DATA LOSS: discards the rich formatting of every discussion post (body_md plain text is kept).
-- Deploy the code revert first (the discussion pages and actions read/write these columns).
begin;
set local lock_timeout = '5s';

alter table lectern.discussion_threads drop column if exists body_json;
alter table lectern.discussion_replies drop column if exists body_json;

notify pgrst, 'reload schema';
commit;
