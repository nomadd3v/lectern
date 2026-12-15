-- 004_lectern_soft_delete_rpc.sql
-- Companion to 003 (ADR-002). Postgres applies SELECT policies to the NEW row
-- of an UPDATE that reads the table (any WHERE clause does), so with 003's
-- "deleted rows are invisible to everyone" SELECT policies, no app role can
-- set deleted_at through PostgREST — the soft-delete blocks itself with
-- "new row violates row-level security policy". (Verified empirically.)
--
-- Fix: soft deletion goes through a SECURITY DEFINER RPC that authorizes
-- explicitly and updates with definer rights — the same structural pattern as
-- submit_quiz_attempt(). There is deliberately NO un-delete RPC: restore
-- remains console-only, and deleted rows stay invisible to direct UPDATE
-- (anti-resurrection USING from 003).

create function lectern.soft_delete(p_kind text, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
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
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;
