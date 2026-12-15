-- 005_lectern_course_resources.sql
-- Digital textbooks / course-level resource library (ADR-003), born with the
-- ADR-002 posture: insert-only write surface, soft delete via RPC, no
-- UPDATE/DELETE policies or grants, storage objects never deleted.

create table lectern.course_resources (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id) on delete cascade,
  kind lectern.attachment_kind not null,
  title text not null,
  -- Textbook metadata (author / publisher / edition, free-form).
  author text,
  storage_path text,
  url text,
  mime_type text,
  size_bytes bigint,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (
    (kind = 'file' and storage_path is not null)
    or (kind = 'link' and url is not null)
  )
);

create index course_resources_course_idx
  on lectern.course_resources (course_id, sort_order);

alter table lectern.course_resources enable row level security;

create policy course_resources_select on lectern.course_resources for select
  using (deleted_at is null and lectern.can_access_course(course_id));
create policy course_resources_insert on lectern.course_resources for insert
  with check (lectern.is_course_instructor(course_id));
-- Deliberately NO update/delete policies: v1 has no edit feature, soft delete
-- goes through the security-definer RPC below, hard delete is console-only.

-- 001's default privileges granted ALL to authenticated on new tables.
revoke update, delete on lectern.course_resources from authenticated;

-- ── soft_delete: add the course_resource branch ──────────────────────────────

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
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;

-- ── Storage policies for the resources/ prefix ───────────────────────────────
-- resources/{course_id}/{ts}-{filename} (lib/storage-paths.ts resourcePath).
-- SELECT = course members (signed-URL download authz); INSERT = course staff.
-- No update/delete storage policies exist for this bucket (ADR-002).

create policy lectern_storage_resources_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'resources'
    and lectern.can_access_course(((storage.foldername(name))[2])::uuid)
  );

create policy lectern_storage_resources_insert on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'resources'
    and lectern.is_course_instructor(((storage.foldername(name))[2])::uuid)
  );
