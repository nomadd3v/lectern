-- 014_lectern_quiz_visibility.sql
-- Per-quiz draft/published visibility (ADR-009; QA finding 2026-07-19: an
-- accepted import's quiz was live to students the moment it was inserted —
-- quizzes had no draft state at all, unlike lessons since 011).
--
-- Mirror of 011's lesson pattern:
--   published_at IS NULL  → draft: visible to course staff only.
--   published_at NOT NULL → published: visible to everyone can_read_course
--                           allows (enrolled, alumni, staff).
-- Column is NULLABLE with default now(): existing rows backfill to now()
-- (visible — behavior unchanged for every quiz that exists today), and the
-- currently deployed createQuiz omits the column so its inserts stay visible
-- until the new app code explicitly writes NULL. Same backward-compat
-- maneuver 011 used for lessons.
--
-- submit_quiz_attempt is SECURITY DEFINER (bypasses RLS) so it needs its own
-- gate: students cannot attempt a draft quiz ("quiz not found" — existence
-- not leaked); course staff still can (self-testing posture, 006).

alter table lectern.quizzes add column published_at timestamptz default now();

drop policy quizzes_select on lectern.quizzes;
create policy quizzes_select on lectern.quizzes for select
  using (
    deleted_at is null
    and (
      lectern.is_course_instructor(course_id)
      or (published_at is not null and lectern.can_read_course(course_id))
    )
  );

drop policy quiz_questions_select on lectern.quiz_questions;
create policy quiz_questions_select on lectern.quiz_questions for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.quizzes q
      where q.id = quiz_id and q.deleted_at is null
        and (
          lectern.is_course_instructor(q.course_id)
          or (q.published_at is not null and lectern.can_read_course(q.course_id))
        )
    )
  );

drop policy quiz_options_select on lectern.quiz_options;
create policy quiz_options_select on lectern.quiz_options for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.quiz_questions qq
      join lectern.quizzes q on q.id = qq.quiz_id
      where qq.id = question_id
        and qq.deleted_at is null and q.deleted_at is null
        and (
          lectern.is_course_instructor(q.course_id)
          or (q.published_at is not null and lectern.can_read_course(q.course_id))
        )
    )
  );

-- Full 006 body + the draft gate (marked NEW).
create or replace function lectern.submit_quiz_attempt(p_quiz_id uuid, p_answers jsonb)
returns lectern.quiz_attempts
language plpgsql security definer set search_path = '' as $$
declare
  v_student uuid := auth.uid();
  v_course uuid;
  v_limit int;
  v_published timestamptz;
  v_used int;
  v_total int;
  v_score int;
  v_attempt lectern.quiz_attempts;
begin
  if v_student is null then
    raise exception 'not authenticated';
  end if;

  select q.course_id, q.attempt_limit, q.published_at
    into v_course, v_limit, v_published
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
  if not (
    lectern.is_enrolled(v_course)
    or lectern.is_course_instructor(v_course)
  ) then
    raise exception 'not enrolled in this course';
  end if;
  -- NEW (014): drafts are attemptable by course staff only.
  if v_published is null and not lectern.is_course_instructor(v_course) then
    raise exception 'quiz not found';
  end if;

  select count(*) into v_used
  from lectern.quiz_attempts a
  where a.quiz_id = p_quiz_id and a.student_id = v_student;
  -- Course staff test freely; the limit binds students only.
  if v_used >= v_limit and not lectern.is_course_instructor(v_course) then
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
