-- 059_lectern_quiz_shuffle.sql
-- Per-quiz "Shuffle questions and answers" toggle (on by default). Display-only:
-- the order is derived in app code from student + quiz + attempt number, and
-- submit_quiz_attempt already grades by option id (never by position), so the RPC
-- is untouched. No new table, no policy or grant changes (ADR-002 posture intact).
-- Deploy order: apply BEFORE merging the code. Rollback: supabase/rollback/059_*.down.sql.
alter table lectern.quizzes
  add column shuffle_choices boolean not null default true;

notify pgrst, 'reload schema';
