-- 053_lectern_course_lecturer_name.sql
-- courses.lecturer_name: who teaches on the recorded videos, when that is someone other than the
-- course instructor (OT Survey: Prof. Rivera on video, Pastor Rivera is the instructor for
-- questions and grading). Null = the instructor is also the lecturer (every other course).
--
-- Display-only free text. A new nullable column on lectern.courses inherits the existing
-- courses_select / courses_update policies and the restrictive tenant_isolation policy (they are
-- row-level, no column grants exist), so no policy or grant changes are needed.
--
-- ADDITIVE ONLY: one nullable column, no default, no backfill (so no table rewrite).
-- Rollback: supabase/rollback/053_lectern_course_lecturer_name.down.sql

begin;
set local lock_timeout = '5s';

alter table lectern.courses
  add column lecturer_name text
    constraint courses_lecturer_name_len check (lecturer_name is null or char_length(lecturer_name) between 1 and 120);

comment on column lectern.courses.lecturer_name is
  'Who teaches on the recorded videos when different from the instructor. Null = the instructor.';

notify pgrst, 'reload schema';
commit;
