-- 059_lectern_quiz_shuffle DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Deploy the code revert first (the quiz page selects * and the settings form writes this column).
begin;
set local lock_timeout = '5s';
alter table lectern.quizzes drop column if exists shuffle_choices;
notify pgrst, 'reload schema';
commit;
