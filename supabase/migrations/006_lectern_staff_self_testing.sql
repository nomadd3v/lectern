-- 006_lectern_staff_self_testing.sql
-- View-as-student support (ADR-004): course staff (the course's instructor or
-- an admin) may exercise the student write-paths in their own courses — take
-- quizzes (attempt limit waived for staff), submit assignments, mark lessons
-- complete. Scoped via is_course_instructor(); other instructors and
-- non-enrolled students remain blocked. Gradebooks/rosters are
-- enrollment-driven, so staff test rows never surface there.

-- ── submit_quiz_attempt: allow course staff, waive their attempt limit ───────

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
  if not (
    lectern.is_enrolled(v_course)
    or lectern.is_course_instructor(v_course)
  ) then
    raise exception 'not enrolled in this course';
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

-- ── submissions: staff may submit (own row) in their own courses ─────────────

drop policy submissions_insert_student on lectern.submissions;
create policy submissions_insert_student on lectern.submissions for insert
  with check (
    student_id = auth.uid()
    and score is null and graded_by is null and graded_at is null
    and exists (
      select 1 from lectern.assignments a
      where a.id = assignment_id and a.deleted_at is null
        and (
          lectern.is_enrolled(a.course_id)
          or lectern.is_course_instructor(a.course_id)
        )
    )
  );

-- ── lesson completions: staff may mark complete in their own courses ─────────

drop policy lesson_completions_insert on lectern.lesson_completions;
create policy lesson_completions_insert on lectern.lesson_completions for insert
  with check (
    student_id = auth.uid()
    and exists (
      select 1 from lectern.lessons l
      where l.id = lesson_id and l.deleted_at is null
        and (
          lectern.is_enrolled(l.course_id)
          or lectern.is_course_instructor(l.course_id)
        )
    )
  );

-- ── storage: staff may upload submission files in their own courses ──────────
-- (Same shape as 002's policy; only the submissions branch gains the staff
-- path. The resources prefix from 005 is a separate policy, untouched.)

drop policy lectern_storage_insert on storage.objects;
create policy lectern_storage_insert on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lectern'
    and (
      (
        (storage.foldername(name))[1] = 'materials'
        and lectern.is_course_instructor(((storage.foldername(name))[2])::uuid)
      )
      or (
        (storage.foldername(name))[1] = 'submissions'
        and (storage.foldername(name))[4] = auth.uid()::text
        and (
          lectern.is_enrolled(((storage.foldername(name))[2])::uuid)
          or lectern.is_course_instructor(((storage.foldername(name))[2])::uuid)
        )
      )
    )
  );
