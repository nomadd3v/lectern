-- 001_lectern_schema.sql
-- Owning schema: lectern (see ~/Projects/SUPABASE-REGISTRY.md).
-- Shared project <project-ref> — auth.users is shared with other apps;
-- the signup trigger below is guarded by app_source metadata.

create schema if not exists lectern;

-- ── Enums ────────────────────────────────────────────────────────────────────

create type lectern.user_role as enum ('admin', 'instructor', 'student');
create type lectern.approval_status as enum ('pending', 'approved', 'rejected');
create type lectern.course_status as enum ('draft', 'published', 'archived');
create type lectern.enrollment_status as enum ('active', 'completed', 'dropped');
create type lectern.attachment_kind as enum ('file', 'link');
create type lectern.question_kind as enum ('multiple_choice', 'true_false');

-- ── Tables ───────────────────────────────────────────────────────────────────

create table lectern.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null,
  role lectern.user_role not null default 'student',
  status lectern.approval_status not null default 'pending',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table lectern.courses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  status lectern.course_status not null default 'draft',
  instructor_id uuid not null references lectern.profiles (id),
  -- Cohort headroom: intentionally no FK until the cohorts table exists.
  cohort_id uuid,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table lectern.enrollments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id) on delete cascade,
  student_id uuid not null references lectern.profiles (id) on delete cascade,
  status lectern.enrollment_status not null default 'active',
  enrolled_by uuid references lectern.profiles (id),
  -- Certificate/transcript headroom.
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (course_id, student_id)
);

create table lectern.lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id) on delete cascade,
  title text not null,
  -- Optional visual grouping header rendered above this lesson in the syllabus.
  section_title text,
  content_md text not null default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table lectern.lesson_attachments (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references lectern.lessons (id) on delete cascade,
  kind lectern.attachment_kind not null,
  title text not null,
  storage_path text,
  url text,
  mime_type text,
  size_bytes bigint,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  check (
    (kind = 'file' and storage_path is not null)
    or (kind = 'link' and url is not null)
  )
);

create table lectern.lesson_completions (
  lesson_id uuid not null references lectern.lessons (id) on delete cascade,
  student_id uuid not null references lectern.profiles (id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (lesson_id, student_id)
);

create table lectern.assignments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id) on delete cascade,
  title text not null,
  instructions_md text not null default '',
  due_at timestamptz,
  points_possible numeric not null default 100 check (points_possible > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table lectern.submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references lectern.assignments (id) on delete cascade,
  student_id uuid not null references lectern.profiles (id) on delete cascade,
  body_text text,
  file_path text,
  submitted_at timestamptz not null default now(),
  score numeric check (score >= 0),
  feedback text,
  graded_by uuid references lectern.profiles (id),
  graded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, student_id)
);

create table lectern.quizzes (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id) on delete cascade,
  title text not null,
  description text not null default '',
  attempt_limit int not null default 1 check (attempt_limit >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table lectern.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references lectern.quizzes (id) on delete cascade,
  prompt text not null,
  kind lectern.question_kind not null default 'multiple_choice',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- Options deliberately carry NO correctness flag — students can read this table.
create table lectern.quiz_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references lectern.quiz_questions (id) on delete cascade,
  label text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- Correct answers live here, behind staff-only RLS. Students have no SELECT path.
create table lectern.quiz_answers (
  question_id uuid primary key references lectern.quiz_questions (id) on delete cascade,
  correct_option_id uuid not null references lectern.quiz_options (id) on delete cascade
);

-- No INSERT/UPDATE policies exist for this table: rows are created exclusively
-- by the submit_quiz_attempt() security-definer RPC, which computes the score.
create table lectern.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references lectern.quizzes (id) on delete cascade,
  student_id uuid not null references lectern.profiles (id) on delete cascade,
  attempt_number int not null,
  answers jsonb not null,
  score int not null,
  total int not null,
  submitted_at timestamptz not null default now(),
  unique (quiz_id, student_id, attempt_number)
);

create table lectern.discussion_threads (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id) on delete cascade,
  author_id uuid not null references lectern.profiles (id) on delete cascade,
  title text not null,
  body_md text not null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table lectern.discussion_replies (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references lectern.discussion_threads (id) on delete cascade,
  author_id uuid not null references lectern.profiles (id) on delete cascade,
  parent_reply_id uuid references lectern.discussion_replies (id) on delete cascade,
  body_md text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Indexes ──────────────────────────────────────────────────────────────────

create index profiles_status_idx on lectern.profiles (status);
create index courses_instructor_idx on lectern.courses (instructor_id);
create index enrollments_student_idx on lectern.enrollments (student_id);
create index enrollments_course_idx on lectern.enrollments (course_id);
create index lessons_course_idx on lectern.lessons (course_id, sort_order);
create index lesson_attachments_lesson_idx on lectern.lesson_attachments (lesson_id, sort_order);
create index lesson_completions_student_idx on lectern.lesson_completions (student_id);
create index assignments_course_idx on lectern.assignments (course_id);
create index submissions_assignment_idx on lectern.submissions (assignment_id);
create index submissions_student_idx on lectern.submissions (student_id);
create index quizzes_course_idx on lectern.quizzes (course_id);
create index quiz_questions_quiz_idx on lectern.quiz_questions (quiz_id, sort_order);
create index quiz_options_question_idx on lectern.quiz_options (question_id, sort_order);
create index quiz_attempts_quiz_student_idx on lectern.quiz_attempts (quiz_id, student_id);
create index discussion_threads_course_idx on lectern.discussion_threads (course_id, created_at desc);
create index discussion_replies_thread_idx on lectern.discussion_replies (thread_id, created_at);

-- ── Role-check helper functions (the RLS backbone) ──────────────────────────
-- All SECURITY DEFINER (owner bypasses RLS → no recursion when policies on
-- profiles/courses/enrollments call them), STABLE, empty search_path.
-- NOTE: "current_role" is a reserved word — hence member_role().

create function lectern.member_role() returns lectern.user_role
language sql stable security definer set search_path = '' as $$
  select p.role from lectern.profiles p
  where p.id = auth.uid() and p.status = 'approved';
$$;

create function lectern.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(lectern.member_role() = 'admin', false);
$$;

create function lectern.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(lectern.member_role() in ('admin', 'instructor'), false);
$$;

create function lectern.is_course_instructor(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select lectern.is_admin() or (
    coalesce(lectern.member_role() = 'instructor', false)
    and exists (
      select 1 from lectern.courses c
      where c.id = cid and c.instructor_id = auth.uid()
    )
  );
$$;

create function lectern.is_enrolled(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from lectern.enrollments e
    where e.course_id = cid and e.student_id = auth.uid() and e.status = 'active'
  );
$$;

create function lectern.can_access_course(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select lectern.is_course_instructor(cid) or (
    lectern.is_enrolled(cid)
    and exists (
      select 1 from lectern.courses c
      where c.id = cid and c.status = 'published'
    )
  );
$$;

-- ── Triggers ─────────────────────────────────────────────────────────────────

create function lectern.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'courses', 'lessons', 'assignments', 'submissions',
    'quizzes', 'discussion_threads', 'discussion_replies'
  ] loop
    execute format(
      'create trigger set_updated_at before update on lectern.%I
       for each row execute function lectern.set_updated_at()', t);
  end loop;
end;
$$;

-- auth.users is SHARED across apps on this project: only create a profile when
-- the signup came from this app (signup form passes app_source metadata).
create function lectern.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_user_meta_data ->> 'app_source' = 'lectern' then
    insert into lectern.profiles (id, email, full_name)
    values (
      new.id,
      new.email,
      coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email)
    );
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created_lectern
  after insert on auth.users
  for each row execute function lectern.handle_new_user();

-- Users may edit their own profile (name/avatar) but never their role or
-- approval status. WITH CHECK can't compare OLD vs NEW; a trigger can.
-- auth.uid() IS NULL = direct SQL (postgres/service_role) — allowed for seeding.
create function lectern.protect_profile_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and (new.role is distinct from old.role
          or new.status is distinct from old.status)
     and not lectern.is_admin() then
    raise exception 'only admins can change role or approval status';
  end if;
  return new;
end;
$$;

create trigger protect_profile_fields
  before update on lectern.profiles
  for each row execute function lectern.protect_profile_fields();

-- ── Quiz submission RPC (prevents answer leakage AND score forgery) ─────────

create function lectern.submit_quiz_attempt(p_quiz_id uuid, p_answers jsonb)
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
  from lectern.quizzes q where q.id = p_quiz_id;
  if v_course is null then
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
  from lectern.quiz_questions qq where qq.quiz_id = p_quiz_id;
  if v_total = 0 then
    raise exception 'quiz has no questions';
  end if;

  select count(*) into v_score
  from lectern.quiz_questions qq
  join lectern.quiz_answers qa on qa.question_id = qq.id
  join lectern.quiz_options qo on qo.id = qa.correct_option_id
  where qq.quiz_id = p_quiz_id
    and qo.question_id = qq.id
    and (p_answers ->> qq.id::text) = qa.correct_option_id::text;

  insert into lectern.quiz_attempts
    (quiz_id, student_id, attempt_number, answers, score, total)
  values (p_quiz_id, v_student, v_used + 1, p_answers, v_score, v_total)
  returning * into v_attempt;

  return v_attempt;
end;
$$;

-- ── Row Level Security ───────────────────────────────────────────────────────

alter table lectern.profiles enable row level security;
alter table lectern.courses enable row level security;
alter table lectern.enrollments enable row level security;
alter table lectern.lessons enable row level security;
alter table lectern.lesson_attachments enable row level security;
alter table lectern.lesson_completions enable row level security;
alter table lectern.assignments enable row level security;
alter table lectern.submissions enable row level security;
alter table lectern.quizzes enable row level security;
alter table lectern.quiz_questions enable row level security;
alter table lectern.quiz_options enable row level security;
alter table lectern.quiz_answers enable row level security;
alter table lectern.quiz_attempts enable row level security;
alter table lectern.discussion_threads enable row level security;
alter table lectern.discussion_replies enable row level security;

-- profiles
create policy profiles_select on lectern.profiles for select
  using (
    id = auth.uid()
    or lectern.is_admin()
    or (lectern.member_role() is not null and status = 'approved')
  );
-- Request-access path for pre-existing shared-project accounts (the signup
-- trigger bypasses RLS as definer; this covers self-service inserts only).
create policy profiles_insert_self on lectern.profiles for insert
  with check (id = auth.uid() and role = 'student' and status = 'pending');
create policy profiles_update on lectern.profiles for update
  using (id = auth.uid() or lectern.is_admin())
  with check (id = auth.uid() or lectern.is_admin());
create policy profiles_delete_admin on lectern.profiles for delete
  using (lectern.is_admin());

-- courses
create policy courses_select on lectern.courses for select
  using (
    lectern.is_staff()
    or (status = 'published' and lectern.is_enrolled(id))
  );
create policy courses_insert on lectern.courses for insert
  with check (
    lectern.is_staff()
    and (instructor_id = auth.uid() or lectern.is_admin())
  );
create policy courses_update on lectern.courses for update
  using (lectern.is_course_instructor(id));
create policy courses_delete on lectern.courses for delete
  using (lectern.is_admin());

-- enrollments
create policy enrollments_select on lectern.enrollments for select
  using (student_id = auth.uid() or lectern.is_course_instructor(course_id));
create policy enrollments_insert on lectern.enrollments for insert
  with check (lectern.is_course_instructor(course_id));
create policy enrollments_update on lectern.enrollments for update
  using (lectern.is_course_instructor(course_id));
create policy enrollments_delete on lectern.enrollments for delete
  using (lectern.is_course_instructor(course_id));

-- lessons
create policy lessons_select on lectern.lessons for select
  using (lectern.can_access_course(course_id));
create policy lessons_insert on lectern.lessons for insert
  with check (lectern.is_course_instructor(course_id));
create policy lessons_update on lectern.lessons for update
  using (lectern.is_course_instructor(course_id));
create policy lessons_delete on lectern.lessons for delete
  using (lectern.is_course_instructor(course_id));

-- lesson_attachments (scoped via parent lesson)
create policy lesson_attachments_select on lectern.lesson_attachments for select
  using (exists (
    select 1 from lectern.lessons l
    where l.id = lesson_id and lectern.can_access_course(l.course_id)
  ));
create policy lesson_attachments_insert on lectern.lesson_attachments for insert
  with check (exists (
    select 1 from lectern.lessons l
    where l.id = lesson_id and lectern.is_course_instructor(l.course_id)
  ));
create policy lesson_attachments_update on lectern.lesson_attachments for update
  using (exists (
    select 1 from lectern.lessons l
    where l.id = lesson_id and lectern.is_course_instructor(l.course_id)
  ));
create policy lesson_attachments_delete on lectern.lesson_attachments for delete
  using (exists (
    select 1 from lectern.lessons l
    where l.id = lesson_id and lectern.is_course_instructor(l.course_id)
  ));

-- lesson_completions
create policy lesson_completions_select on lectern.lesson_completions for select
  using (
    student_id = auth.uid()
    or exists (
      select 1 from lectern.lessons l
      where l.id = lesson_id and lectern.is_course_instructor(l.course_id)
    )
  );
create policy lesson_completions_insert on lectern.lesson_completions for insert
  with check (
    student_id = auth.uid()
    and exists (
      select 1 from lectern.lessons l
      where l.id = lesson_id and lectern.is_enrolled(l.course_id)
    )
  );
create policy lesson_completions_delete on lectern.lesson_completions for delete
  using (student_id = auth.uid());

-- assignments
create policy assignments_select on lectern.assignments for select
  using (lectern.can_access_course(course_id));
create policy assignments_insert on lectern.assignments for insert
  with check (lectern.is_course_instructor(course_id));
create policy assignments_update on lectern.assignments for update
  using (lectern.is_course_instructor(course_id));
create policy assignments_delete on lectern.assignments for delete
  using (lectern.is_course_instructor(course_id));

-- submissions: students own theirs until graded; staff grade
create policy submissions_select on lectern.submissions for select
  using (
    student_id = auth.uid()
    or exists (
      select 1 from lectern.assignments a
      where a.id = assignment_id and lectern.is_course_instructor(a.course_id)
    )
  );
create policy submissions_insert_student on lectern.submissions for insert
  with check (
    student_id = auth.uid()
    and score is null and graded_by is null and graded_at is null
    and exists (
      select 1 from lectern.assignments a
      where a.id = assignment_id and lectern.is_enrolled(a.course_id)
    )
  );
create policy submissions_update_student on lectern.submissions for update
  using (student_id = auth.uid() and score is null and graded_by is null)
  with check (
    student_id = auth.uid()
    and score is null and graded_by is null and graded_at is null
  );
create policy submissions_update_staff on lectern.submissions for update
  using (exists (
    select 1 from lectern.assignments a
    where a.id = assignment_id and lectern.is_course_instructor(a.course_id)
  ));
create policy submissions_delete_staff on lectern.submissions for delete
  using (exists (
    select 1 from lectern.assignments a
    where a.id = assignment_id and lectern.is_course_instructor(a.course_id)
  ));

-- quizzes
create policy quizzes_select on lectern.quizzes for select
  using (lectern.can_access_course(course_id));
create policy quizzes_insert on lectern.quizzes for insert
  with check (lectern.is_course_instructor(course_id));
create policy quizzes_update on lectern.quizzes for update
  using (lectern.is_course_instructor(course_id));
create policy quizzes_delete on lectern.quizzes for delete
  using (lectern.is_course_instructor(course_id));

-- quiz_questions (scoped via parent quiz)
create policy quiz_questions_select on lectern.quiz_questions for select
  using (exists (
    select 1 from lectern.quizzes q
    where q.id = quiz_id and lectern.can_access_course(q.course_id)
  ));
create policy quiz_questions_insert on lectern.quiz_questions for insert
  with check (exists (
    select 1 from lectern.quizzes q
    where q.id = quiz_id and lectern.is_course_instructor(q.course_id)
  ));
create policy quiz_questions_update on lectern.quiz_questions for update
  using (exists (
    select 1 from lectern.quizzes q
    where q.id = quiz_id and lectern.is_course_instructor(q.course_id)
  ));
create policy quiz_questions_delete on lectern.quiz_questions for delete
  using (exists (
    select 1 from lectern.quizzes q
    where q.id = quiz_id and lectern.is_course_instructor(q.course_id)
  ));

-- quiz_options (readable by course members; writable by staff)
create policy quiz_options_select on lectern.quiz_options for select
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id and lectern.can_access_course(q.course_id)
  ));
create policy quiz_options_insert on lectern.quiz_options for insert
  with check (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id and lectern.is_course_instructor(q.course_id)
  ));
create policy quiz_options_update on lectern.quiz_options for update
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id and lectern.is_course_instructor(q.course_id)
  ));
create policy quiz_options_delete on lectern.quiz_options for delete
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id and lectern.is_course_instructor(q.course_id)
  ));

-- quiz_answers: STAFF ONLY. No student SELECT path exists, by design.
create policy quiz_answers_select_staff on lectern.quiz_answers for select
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id and lectern.is_course_instructor(q.course_id)
  ));
create policy quiz_answers_insert_staff on lectern.quiz_answers for insert
  with check (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id and lectern.is_course_instructor(q.course_id)
  ));
create policy quiz_answers_update_staff on lectern.quiz_answers for update
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id and lectern.is_course_instructor(q.course_id)
  ));
create policy quiz_answers_delete_staff on lectern.quiz_answers for delete
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id and lectern.is_course_instructor(q.course_id)
  ));

-- quiz_attempts: read own / staff read; NO insert/update policies (RPC only)
create policy quiz_attempts_select on lectern.quiz_attempts for select
  using (
    student_id = auth.uid()
    or exists (
      select 1 from lectern.quizzes q
      where q.id = quiz_id and lectern.is_course_instructor(q.course_id)
    )
  );
create policy quiz_attempts_delete_staff on lectern.quiz_attempts for delete
  using (exists (
    select 1 from lectern.quizzes q
    where q.id = quiz_id and lectern.is_course_instructor(q.course_id)
  ));

-- discussion_threads
create policy discussion_threads_select on lectern.discussion_threads for select
  using (lectern.can_access_course(course_id));
create policy discussion_threads_insert on lectern.discussion_threads for insert
  with check (author_id = auth.uid() and lectern.can_access_course(course_id));
create policy discussion_threads_update on lectern.discussion_threads for update
  using (author_id = auth.uid() or lectern.is_course_instructor(course_id));
create policy discussion_threads_delete on lectern.discussion_threads for delete
  using (author_id = auth.uid() or lectern.is_course_instructor(course_id));

-- discussion_replies (scoped via parent thread)
create policy discussion_replies_select on lectern.discussion_replies for select
  using (exists (
    select 1 from lectern.discussion_threads t
    where t.id = thread_id and lectern.can_access_course(t.course_id)
  ));
create policy discussion_replies_insert on lectern.discussion_replies for insert
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from lectern.discussion_threads t
      where t.id = thread_id and lectern.can_access_course(t.course_id)
    )
  );
create policy discussion_replies_update on lectern.discussion_replies for update
  using (
    author_id = auth.uid()
    or exists (
      select 1 from lectern.discussion_threads t
      where t.id = thread_id and lectern.is_course_instructor(t.course_id)
    )
  );
create policy discussion_replies_delete on lectern.discussion_replies for delete
  using (
    author_id = auth.uid()
    or exists (
      select 1 from lectern.discussion_threads t
      where t.id = thread_id and lectern.is_course_instructor(t.course_id)
    )
  );

-- ── Grants (required for PostgREST even with correct RLS) ────────────────────
-- anon gets schema usage only: every policy requires auth.uid(), so anon reads
-- nothing, but PostgREST needs the schema to resolve.

grant usage on schema lectern to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema lectern
  to authenticated, service_role;
grant execute on all functions in schema lectern to authenticated, service_role;
alter default privileges in schema lectern
  grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema lectern
  grant execute on functions to authenticated, service_role;
