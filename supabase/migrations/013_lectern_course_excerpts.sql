-- 013_lectern_course_excerpts.sql
-- Review before applying: this migration has not been run against a production database.
--
-- Excerpt library (ADR-007): a per-course, STAFF-ONLY collection of short
-- passages an instructor saves while importing readings, then drops into a
-- lesson as an attributed quote (authoring-side feature — NO student access,
-- the excerpts themselves never render to students; only the quote block an
-- instructor inserts does, and that is plain lesson markdown).
--
-- Born with the ADR-002 posture from day one: insert + metadata-edit surface,
-- soft delete via the security-definer RPC, NO update/delete of already-deleted
-- rows, NO storage, hard delete/restore console-only.

create table lectern.course_excerpts (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id) on delete cascade,
  text text not null,
  source text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index course_excerpts_course_idx
  on lectern.course_excerpts (course_id, created_at);

alter table lectern.course_excerpts enable row level security;

-- Staff-only, everywhere. SELECT/INSERT/UPDATE are gated on
-- is_course_instructor (mirrors 005/008 house style, minus the student-facing
-- can_access_course path course_resources uses — excerpts are never read by
-- students). deleted_at-is-null predicates on SELECT/UPDATE encode the
-- anti-resurrection split (007/008): a soft-deleted excerpt is invisible and
-- can't be edited back to life; the SELECT policy also blocks any UPDATE that
-- tries to set deleted_at (the NEW row would be invisible to the updater —
-- hence soft delete goes through the RPC below, not a direct UPDATE).
create policy course_excerpts_select on lectern.course_excerpts for select
  using (deleted_at is null and lectern.is_course_instructor(course_id));
create policy course_excerpts_insert on lectern.course_excerpts for insert
  with check (lectern.is_course_instructor(course_id));
create policy course_excerpts_update on lectern.course_excerpts for update
  using (deleted_at is null and lectern.is_course_instructor(course_id))
  with check (lectern.is_course_instructor(course_id));
-- Deliberately NO student policies and NO delete policy.

-- 001's default privileges granted ALL to authenticated on new tables. Revoke
-- DELETE explicitly (ADR-002: no app role ever hard-deletes); UPDATE stays
-- granted so updateExcerpt (metadata edit) works through the policy above.
revoke delete on lectern.course_excerpts from authenticated;

-- ── soft_delete: add the course_excerpt branch ───────────────────────────────
-- LESSON LEARNED (010's header): soft_delete() is whatever migration REPLACED
-- it LAST — this create-or-replace copies 010's COMPLETE body (every branch:
-- course, lesson, lesson_attachment, assignment, quiz, quiz_question,
-- quiz_option with its two guards, discussion_thread, discussion_reply,
-- course_resource, cohort) and adds course_excerpt. Dropping any branch would
-- break that feature in prod (009 did exactly that with cohort).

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

  elsif p_kind = 'cohort' then
    if not lectern.is_admin() then
      raise exception 'only admins can delete a cohort';
    end if;
    update lectern.cohorts
    set deleted_at = now()
    where id = p_id and deleted_at is null;
    return found;

  elsif p_kind = 'course_excerpt' then
    update lectern.course_excerpts ce
    set deleted_at = now()
    where ce.id = p_id and ce.deleted_at is null
      and lectern.is_course_instructor(ce.course_id);
    return found;
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;
