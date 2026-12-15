-- 009_lectern_quiz_option_soft_delete.sql
-- authoring-v2 Phase 1 (quiz builder v2): instructors can now remove answer
-- options while editing a question. 003 deliberately gave quiz_options no
-- deleted_at ("options live and die with their parent question"), which made
-- true removal impossible — the interim app workaround was relabel-reuse with
-- net shrink refused. This migration gives options the standard ADR-002
-- soft-delete lane instead.
--
-- Backward-compatible with the currently-deployed main app:
--   * column is nullable, no backfill — every existing row stays live;
--   * SELECT policy gains `deleted_at is null`, which existing rows all
--     satisfy; the deployed app never writes deleted_at, so nothing it can
--     do changes behavior;
--   * soft_delete() gains a branch — purely additive.
--
-- The everyone-blind SELECT posture means no app role can set deleted_at via
-- direct UPDATE (Postgres applies SELECT policies to the UPDATE's NEW row —
-- see 004's header). Deletion therefore goes through the soft_delete() RPC,
-- which also enforces two integrity invariants AT THE DATABASE (the RPC is
-- directly callable by any course instructor, so app-side validation alone
-- is not enough):
--   1. the current correct answer can never be deleted (quiz_answers must
--      always point at a live option — scoring in submit_quiz_attempt joins
--      on correct_option_id and must stay achievable by students);
--   2. a question keeps at least two live options.

-- ── column ───────────────────────────────────────────────────────────────────

alter table lectern.quiz_options add column deleted_at timestamptz;

-- ── policies: deleted options invisible to everyone; no resurrection ────────

drop policy quiz_options_select on lectern.quiz_options;
create policy quiz_options_select on lectern.quiz_options for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.quiz_questions qq
      join lectern.quizzes q on q.id = qq.quiz_id
      where qq.id = question_id
        and qq.deleted_at is null and q.deleted_at is null
        and lectern.can_read_course(q.course_id)
    )
  );

drop policy quiz_options_update on lectern.quiz_options;
create policy quiz_options_update on lectern.quiz_options for update
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.quiz_questions qq
      join lectern.quizzes q on q.id = qq.quiz_id
      where qq.id = question_id
        and qq.deleted_at is null and q.deleted_at is null
        and lectern.is_course_instructor(q.course_id)
    )
  );

-- ── soft_delete: add the quiz_option branch ──────────────────────────────────

create or replace function lectern.soft_delete(p_kind text, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_question uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  -- Each branch encodes who may soft-delete what (mirrors the pre-003 DELETE
  -- policies). is_course_instructor() is false for deleted courses, so the
  -- whole subtree of a deleted course is automatically locked. Returns true
  -- if a row was flagged; false = not found / already deleted / not allowed.
  if p_kind = 'course' then
    if not lectern.is_admin() then
      raise exception 'only admins can delete a course';
    end if;
    update lectern.courses
    set deleted_at = now()
    where id = p_id and deleted_at is null;
    return found;

  elsif p_kind = 'lesson' then
    update lectern.lessons l
    set deleted_at = now()
    where l.id = p_id and l.deleted_at is null
      and lectern.is_course_instructor(l.course_id);
    return found;

  elsif p_kind = 'lesson_attachment' then
    update lectern.lesson_attachments a
    set deleted_at = now()
    where a.id = p_id and a.deleted_at is null
      and exists (
        select 1 from lectern.lessons l
        where l.id = a.lesson_id and l.deleted_at is null
          and lectern.is_course_instructor(l.course_id)
      );
    return found;

  elsif p_kind = 'assignment' then
    update lectern.assignments a
    set deleted_at = now()
    where a.id = p_id and a.deleted_at is null
      and lectern.is_course_instructor(a.course_id);
    return found;

  elsif p_kind = 'quiz' then
    update lectern.quizzes q
    set deleted_at = now()
    where q.id = p_id and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id);
    return found;

  elsif p_kind = 'quiz_question' then
    update lectern.quiz_questions qq
    set deleted_at = now()
    where qq.id = p_id and qq.deleted_at is null
      and exists (
        select 1 from lectern.quizzes q
        where q.id = qq.quiz_id and q.deleted_at is null
          and lectern.is_course_instructor(q.course_id)
      );
    return found;

  elsif p_kind = 'quiz_option' then
    select o.question_id into v_question
    from lectern.quiz_options o
    where o.id = p_id and o.deleted_at is null;
    if v_question is null then
      return false;
    end if;
    -- Invariant 1: the answer key must always point at a live option.
    if exists (
      select 1 from lectern.quiz_answers qa
      where qa.correct_option_id = p_id
    ) then
      raise exception 'this option is the correct answer — pick a new correct answer first';
    end if;
    -- Invariant 2: a question keeps at least two live options.
    if (
      select count(*) from lectern.quiz_options sib
      where sib.question_id = v_question
        and sib.deleted_at is null and sib.id <> p_id
    ) < 2 then
      raise exception 'a question needs at least two answer choices';
    end if;
    update lectern.quiz_options o
    set deleted_at = now()
    where o.id = p_id and o.deleted_at is null
      and exists (
        select 1 from lectern.quiz_questions qq
        join lectern.quizzes q on q.id = qq.quiz_id
        where qq.id = o.question_id
          and qq.deleted_at is null and q.deleted_at is null
          and lectern.is_course_instructor(q.course_id)
      );
    return found;

  elsif p_kind = 'discussion_thread' then
    update lectern.discussion_threads t
    set deleted_at = now()
    where t.id = p_id and t.deleted_at is null
      and (t.author_id = v_uid or lectern.is_course_instructor(t.course_id));
    return found;

  elsif p_kind = 'discussion_reply' then
    update lectern.discussion_replies r
    set deleted_at = now()
    where r.id = p_id and r.deleted_at is null
      and (
        r.author_id = v_uid
        or exists (
          select 1 from lectern.discussion_threads t
          where t.id = r.thread_id and t.deleted_at is null
            and lectern.is_course_instructor(t.course_id)
        )
      );
    return found;

  elsif p_kind = 'course_resource' then
    update lectern.course_resources cr
    set deleted_at = now()
    where cr.id = p_id and cr.deleted_at is null
      and lectern.is_course_instructor(cr.course_id);
    return found;
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;
