-- 003_lectern_soft_delete.sql
-- Soft-delete content lifecycle + destructive-delete lockout (ADR-002).
--
-- Threat model: a compromised admin/instructor account must not be able to
-- permanently destroy content, student work, or storage files. Every in-app
-- "delete" becomes an UPDATE setting deleted_at; hard deletion, restore, and
-- storage cleanup are console-only (service_role / direct SQL, which bypass
-- RLS and hit no grants revoked here).
--
-- Mechanics:
--   1. deleted_at on the 8 content tables (NOT on student work: submissions,
--      quiz_attempts, enrollments, lesson_completions have no in-app delete).
--   2. Liveness folded into is_course_instructor / can_access_course — one
--      change hides/locks the entire subtree of a deleted course.
--   3. All destructive DELETE policies dropped (RLS default-deny) + DELETE
--      revoked from authenticated, incl. storage.objects policies.
--   4. UPDATE policies split USING/WITH CHECK: USING adds "deleted_at is
--      null" (a deleted row is invisible to UPDATE ⇒ no in-app resurrection
--      or editing), explicit WITH CHECK keeps the original predicate.
--      NOTE: even so, no app role can SET deleted_at directly — Postgres
--      also applies the SELECT policies to an UPDATE's NEW row, and deleted
--      rows are invisible to everyone. Soft deletion therefore goes through
--      the security-definer soft_delete() RPC added in 004.
--   5. courses.deleted_at is admin-only via trigger (RLS can't do
--      column-level checks; instructors pass courses_update on own courses).

-- ── 1. Columns ───────────────────────────────────────────────────────────────

alter table lectern.courses              add column deleted_at timestamptz;
alter table lectern.lessons              add column deleted_at timestamptz;
alter table lectern.lesson_attachments   add column deleted_at timestamptz;
alter table lectern.assignments          add column deleted_at timestamptz;
alter table lectern.quizzes              add column deleted_at timestamptz;
alter table lectern.quiz_questions       add column deleted_at timestamptz;
alter table lectern.discussion_threads   add column deleted_at timestamptz;
alter table lectern.discussion_replies   add column deleted_at timestamptz;

-- ── 2. Helpers: a deleted course is dead to every app role ──────────────────
-- The trailing liveness check ANDs the WHOLE result (admins included), so all
-- child-table policies routed through these helpers lock automatically.

create or replace function lectern.is_course_instructor(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (
    lectern.is_admin() or (
      coalesce(lectern.member_role() = 'instructor', false)
      and exists (
        select 1 from lectern.courses c
        where c.id = cid and c.instructor_id = auth.uid()
      )
    )
  ) and exists (
    select 1 from lectern.courses c
    where c.id = cid and c.deleted_at is null
  );
$$;

create or replace function lectern.can_access_course(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select lectern.is_course_instructor(cid) or (
    lectern.is_enrolled(cid)
    and exists (
      select 1 from lectern.courses c
      where c.id = cid and c.status = 'published' and c.deleted_at is null
    )
  );
$$;

-- ── 3. Course deletion is admin-only (trigger; RLS is row-level only) ───────
-- auth.uid() IS NULL = direct SQL (postgres/service_role) — console restore
-- stays possible. In-app resurrection is separately blocked because a deleted
-- course fails is_course_instructor ⇒ courses_update USING never matches.

create function lectern.protect_course_deleted_at() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and new.deleted_at is distinct from old.deleted_at
     and not lectern.is_admin() then
    raise exception 'only admins can delete a course';
  end if;
  return new;
end;
$$;

create trigger protect_course_deleted_at
  before update on lectern.courses
  for each row execute function lectern.protect_course_deleted_at();

-- ── 4. submit_quiz_attempt: SECURITY DEFINER bypasses RLS, needs own guard ──

create or replace function lectern.submit_quiz_attempt(p_quiz_id uuid, p_answers jsonb)
returns lectern.quiz_attempts
language plpgsql security definer set search_path = '' as $$
declare
  v_student uuid := auth.uid();
  v_course uuid;
  v_limit int;
  v_used int;
  v_total int;
  v_score int;
  v_attempt lectern.quiz_attempts;
begin
  if v_student is null then
    raise exception 'not authenticated';
  end if;

  select q.course_id, q.attempt_limit into v_course, v_limit
  from lectern.quizzes q
  where q.id = p_quiz_id and q.deleted_at is null;
  if v_course is null then
    raise exception 'quiz not found';
  end if;
  if not exists (
    select 1 from lectern.courses c
    where c.id = v_course and c.deleted_at is null
  ) then
    raise exception 'quiz not found';
  end if;
  if not lectern.is_enrolled(v_course) then
    raise exception 'not enrolled in this course';
  end if;

  select count(*) into v_used
  from lectern.quiz_attempts a
  where a.quiz_id = p_quiz_id and a.student_id = v_student;
  if v_used >= v_limit then
    raise exception 'attempt limit reached';
  end if;

  select count(*) into v_total
  from lectern.quiz_questions qq
  where qq.quiz_id = p_quiz_id and qq.deleted_at is null;
  if v_total = 0 then
    raise exception 'quiz has no questions';
  end if;

  select count(*) into v_score
  from lectern.quiz_questions qq
  join lectern.quiz_answers qa on qa.question_id = qq.id
  join lectern.quiz_options qo on qo.id = qa.correct_option_id
  where qq.quiz_id = p_quiz_id
    and qq.deleted_at is null
    and qo.question_id = qq.id
    and (p_answers ->> qq.id::text) = qa.correct_option_id::text;

  insert into lectern.quiz_attempts
    (quiz_id, student_id, attempt_number, answers, score, total)
  values (p_quiz_id, v_student, v_used + 1, p_answers, v_score, v_total)
  returning * into v_attempt;

  return v_attempt;
end;
$$;

-- ── 5. Drop every destructive DELETE policy (no policy = deny) ──────────────
-- Kept: lesson_completions_delete (a student un-marking their own completion
-- is the one legitimate, non-destructive in-app DELETE).

drop policy courses_delete on lectern.courses;
drop policy lessons_delete on lectern.lessons;
drop policy lesson_attachments_delete on lectern.lesson_attachments;
drop policy assignments_delete on lectern.assignments;
drop policy submissions_delete_staff on lectern.submissions;
drop policy quizzes_delete on lectern.quizzes;
drop policy quiz_questions_delete on lectern.quiz_questions;
drop policy quiz_options_delete on lectern.quiz_options;
drop policy quiz_answers_delete_staff on lectern.quiz_answers;
drop policy quiz_attempts_delete_staff on lectern.quiz_attempts;
drop policy discussion_threads_delete on lectern.discussion_threads;
drop policy discussion_replies_delete on lectern.discussion_replies;
drop policy enrollments_delete on lectern.enrollments;
drop policy profiles_delete_admin on lectern.profiles;

-- Storage: the app never deletes or overwrites objects (upload paths are
-- timestamp-unique, no upsert). Dropping both policies closes file vandalism.
drop policy lectern_storage_delete on storage.objects;
drop policy lectern_storage_update on storage.objects;

-- ── 6. SELECT policies: deleted rows invisible to every app role ────────────
-- Child-of-deleted-course is covered by the helpers; each policy adds its own
-- row's deleted_at plus non-course parent liveness where the policy joins.

drop policy courses_select on lectern.courses;
create policy courses_select on lectern.courses for select
  using (
    deleted_at is null
    and (
      lectern.is_staff()
      or (status = 'published' and lectern.is_enrolled(id))
    )
  );

drop policy lessons_select on lectern.lessons;
create policy lessons_select on lectern.lessons for select
  using (deleted_at is null and lectern.can_access_course(course_id));

drop policy lesson_attachments_select on lectern.lesson_attachments;
create policy lesson_attachments_select on lectern.lesson_attachments for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.lessons l
      where l.id = lesson_id and l.deleted_at is null
        and lectern.can_access_course(l.course_id)
    )
  );

drop policy assignments_select on lectern.assignments;
create policy assignments_select on lectern.assignments for select
  using (deleted_at is null and lectern.can_access_course(course_id));

drop policy quizzes_select on lectern.quizzes;
create policy quizzes_select on lectern.quizzes for select
  using (deleted_at is null and lectern.can_access_course(course_id));

drop policy quiz_questions_select on lectern.quiz_questions;
create policy quiz_questions_select on lectern.quiz_questions for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.quizzes q
      where q.id = quiz_id and q.deleted_at is null
        and lectern.can_access_course(q.course_id)
    )
  );

drop policy quiz_options_select on lectern.quiz_options;
create policy quiz_options_select on lectern.quiz_options for select
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id
      and qq.deleted_at is null and q.deleted_at is null
      and lectern.can_access_course(q.course_id)
  ));

drop policy quiz_answers_select_staff on lectern.quiz_answers;
create policy quiz_answers_select_staff on lectern.quiz_answers for select
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id
      and qq.deleted_at is null and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id)
  ));

drop policy discussion_threads_select on lectern.discussion_threads;
create policy discussion_threads_select on lectern.discussion_threads for select
  using (deleted_at is null and lectern.can_access_course(course_id));

drop policy discussion_replies_select on lectern.discussion_replies;
create policy discussion_replies_select on lectern.discussion_replies for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.discussion_threads t
      where t.id = thread_id and t.deleted_at is null
        and lectern.can_access_course(t.course_id)
    )
  );

-- submissions / quiz_attempts / enrollments / lesson_completions SELECTs are
-- unchanged: rows under a deleted parent are unreachable in-app (all UI paths
-- navigate parent-first; gradebook fetches assignments/quizzes first, so
-- deleted items drop out of grade math automatically) and must stay readable
-- from the console.

-- ── 7. UPDATE policies: the anti-resurrection USING / WITH CHECK split ──────

drop policy lessons_update on lectern.lessons;
create policy lessons_update on lectern.lessons for update
  using (deleted_at is null and lectern.is_course_instructor(course_id))
  with check (lectern.is_course_instructor(course_id));

drop policy lesson_attachments_update on lectern.lesson_attachments;
create policy lesson_attachments_update on lectern.lesson_attachments for update
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.lessons l
      where l.id = lesson_id and l.deleted_at is null
        and lectern.is_course_instructor(l.course_id)
    )
  )
  with check (exists (
    select 1 from lectern.lessons l
    where l.id = lesson_id and lectern.is_course_instructor(l.course_id)
  ));

drop policy assignments_update on lectern.assignments;
create policy assignments_update on lectern.assignments for update
  using (deleted_at is null and lectern.is_course_instructor(course_id))
  with check (lectern.is_course_instructor(course_id));

drop policy quizzes_update on lectern.quizzes;
create policy quizzes_update on lectern.quizzes for update
  using (deleted_at is null and lectern.is_course_instructor(course_id))
  with check (lectern.is_course_instructor(course_id));

drop policy quiz_questions_update on lectern.quiz_questions;
create policy quiz_questions_update on lectern.quiz_questions for update
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.quizzes q
      where q.id = quiz_id and q.deleted_at is null
        and lectern.is_course_instructor(q.course_id)
    )
  )
  with check (exists (
    select 1 from lectern.quizzes q
    where q.id = quiz_id and lectern.is_course_instructor(q.course_id)
  ));

-- No own deleted_at on options/answers — just parent liveness (no split
-- needed; the implicit WITH CHECK = USING is correct here).
drop policy quiz_options_update on lectern.quiz_options;
create policy quiz_options_update on lectern.quiz_options for update
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id
      and qq.deleted_at is null and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id)
  ));

drop policy quiz_answers_update_staff on lectern.quiz_answers;
create policy quiz_answers_update_staff on lectern.quiz_answers for update
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id
      and qq.deleted_at is null and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id)
  ));

drop policy discussion_threads_update on lectern.discussion_threads;
create policy discussion_threads_update on lectern.discussion_threads for update
  using (
    deleted_at is null
    and (author_id = auth.uid() or lectern.is_course_instructor(course_id))
  )
  with check (author_id = auth.uid() or lectern.is_course_instructor(course_id));

drop policy discussion_replies_update on lectern.discussion_replies;
create policy discussion_replies_update on lectern.discussion_replies for update
  using (
    deleted_at is null
    and (
      author_id = auth.uid()
      or exists (
        select 1 from lectern.discussion_threads t
        where t.id = thread_id and t.deleted_at is null
          and lectern.is_course_instructor(t.course_id)
      )
    )
  )
  with check (
    author_id = auth.uid()
    or exists (
      select 1 from lectern.discussion_threads t
      where t.id = thread_id and lectern.is_course_instructor(t.course_id)
    )
  );

-- courses_update unchanged: helper liveness makes deleted courses invisible
-- to UPDATE, and the trigger gates the deleted_at column itself.

-- ── 8. INSERT policies: no new content under deleted parents ─────────────────
-- (Course-level inserts route through the helpers — already covered.)

drop policy lesson_attachments_insert on lectern.lesson_attachments;
create policy lesson_attachments_insert on lectern.lesson_attachments for insert
  with check (exists (
    select 1 from lectern.lessons l
    where l.id = lesson_id and l.deleted_at is null
      and lectern.is_course_instructor(l.course_id)
  ));

drop policy quiz_questions_insert on lectern.quiz_questions;
create policy quiz_questions_insert on lectern.quiz_questions for insert
  with check (exists (
    select 1 from lectern.quizzes q
    where q.id = quiz_id and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id)
  ));

drop policy quiz_options_insert on lectern.quiz_options;
create policy quiz_options_insert on lectern.quiz_options for insert
  with check (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id
      and qq.deleted_at is null and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id)
  ));

drop policy quiz_answers_insert_staff on lectern.quiz_answers;
create policy quiz_answers_insert_staff on lectern.quiz_answers for insert
  with check (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id
      and qq.deleted_at is null and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id)
  ));

drop policy submissions_insert_student on lectern.submissions;
create policy submissions_insert_student on lectern.submissions for insert
  with check (
    student_id = auth.uid()
    and score is null and graded_by is null and graded_at is null
    and exists (
      select 1 from lectern.assignments a
      where a.id = assignment_id and a.deleted_at is null
        and lectern.is_enrolled(a.course_id)
    )
  );

drop policy discussion_replies_insert on lectern.discussion_replies;
create policy discussion_replies_insert on lectern.discussion_replies for insert
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from lectern.discussion_threads t
      where t.id = thread_id and t.deleted_at is null
        and lectern.can_access_course(t.course_id)
    )
  );

drop policy lesson_completions_insert on lectern.lesson_completions;
create policy lesson_completions_insert on lectern.lesson_completions for insert
  with check (
    student_id = auth.uid()
    and exists (
      select 1 from lectern.lessons l
      where l.id = lesson_id and l.deleted_at is null
        and lectern.is_enrolled(l.course_id)
    )
  );

-- ── 9. Grant hardening: DELETE gone from authenticated entirely ─────────────
-- RLS default-deny already blocks these; the revoke is defense-in-depth.
-- NOTE: 001's `alter default privileges` still grants DELETE on FUTURE tables
-- — revisit if a new table is added. lesson_completions keeps DELETE.

revoke delete on
  lectern.profiles,
  lectern.courses,
  lectern.enrollments,
  lectern.lessons,
  lectern.lesson_attachments,
  lectern.assignments,
  lectern.submissions,
  lectern.quizzes,
  lectern.quiz_questions,
  lectern.quiz_options,
  lectern.quiz_answers,
  lectern.quiz_attempts,
  lectern.discussion_threads,
  lectern.discussion_replies
from authenticated;
