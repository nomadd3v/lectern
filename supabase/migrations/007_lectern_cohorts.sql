-- 007_lectern_cohorts.sql
-- Cohorts/terms (ADR-005): fills the courses.cohort_id headroom with a real
-- table + FK. Born with the ADR-002 posture: soft delete via RPC, no DELETE
-- policy or grant, anti-resurrection USING on UPDATE.

create table lectern.cohorts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  starts_on date,
  ends_on date,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Headroom column becomes a real reference. Hard deletes are console-only;
-- SET NULL keeps console cleanup trivial (courses just lose their label).
alter table lectern.courses
  add constraint courses_cohort_id_fkey
  foreign key (cohort_id) references lectern.cohorts (id) on delete set null;

alter table lectern.cohorts enable row level security;

-- Any approved member may see live cohorts (term labels on course cards).
create policy cohorts_select on lectern.cohorts for select
  using (deleted_at is null and lectern.member_role() is not null);
create policy cohorts_insert on lectern.cohorts for insert
  with check (lectern.is_admin());
create policy cohorts_update on lectern.cohorts for update
  using (deleted_at is null and lectern.is_admin())
  with check (lectern.is_admin());
-- No DELETE policy; grant revoked (001's default privileges granted it).
revoke delete on lectern.cohorts from authenticated;

-- ── soft_delete: add the cohort branch (admin-only) ──────────────────────────

create or replace function lectern.soft_delete(p_kind text, p_id uuid) returns boolean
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
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;
