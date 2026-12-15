-- 038_lectern_pass_gate.sql
-- Certificate pass gate (online-first spike item 1.5). A certificate is issued per
-- course on completing AND passing. Default rule: course grade >= the course's
-- pass threshold (70%) AND every assignment/quiz flagged "required for completion"
-- (the final paper, the final test) has been submitted/attempted. An instructor
-- may still stamp completion below the bar by giving a written reason, which is
-- stored with who gave it. Certificates and transcripts keep keying on
-- enrollments.completed_at, unchanged.
--
-- ADDITIVE ONLY: three new columns plus a flag on assignments and quizzes. No
-- table, policy, grant, trigger or data change.
--
-- ADR-002 posture (explicit): no new table; no DELETE policy or grant is added or
-- altered. The existing courses_update / enrollments_update / assignments and
-- quizzes instructor-update policies already cover who may write these columns
-- (course instructors and admins); students cannot update any of these tables.
-- completion_override_by references profiles ON DELETE SET NULL so a console-only
-- hard delete of a profile cannot cascade into enrollments or block on it.
--
-- NOT YET APPLIED to any database. After applying, regenerate
-- lib/supabase/types.ts (`supabase gen types typescript`). Numbered 038;
-- 037 belongs to the course dates / lesson live fields migration.

alter table lectern.courses
  add column pass_threshold_pct numeric not null default 70
    check (pass_threshold_pct >= 0 and pass_threshold_pct <= 100);

alter table lectern.enrollments
  add column completion_override_reason text,
  add column completion_override_by uuid
    references lectern.profiles (id) on delete set null;

alter table lectern.assignments
  add column is_required_for_completion boolean not null default false;

alter table lectern.quizzes
  add column is_required_for_completion boolean not null default false;
