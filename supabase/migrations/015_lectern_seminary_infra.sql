-- 015_lectern_seminary_infra.sql
-- Seminary-level infrastructure (ADR-010; the client's 2026-07-18 feedback list):
--   1. seminary_pages       — admin-editable About-page content
--   2. seminary_resources   — seminary-wide files/links (flyer, bios, tract)
--                             that don't belong under any one course
--   3. course_resources.requirement — required vs suggested designation
--   4. announcements        — in-app announcements (seminary-wide + per-course)
-- All new tables are born with the ADR-002 posture: no DELETE policy, soft
-- delete via the security-definer RPC, storage objects never deleted in-app.

-- ── helper: approved member of the seminary (any role) ───────────────────────
-- member_role() is non-null only for approved profiles; this names the check.

create function lectern.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select lectern.member_role() is not null;
$$;

-- ── 1. seminary_pages ────────────────────────────────────────────────────────

create table lectern.seminary_pages (
  slug text primary key,
  content_md text not null default '',
  updated_at timestamptz not null default now()
);

alter table lectern.seminary_pages enable row level security;

create policy seminary_pages_select on lectern.seminary_pages for select
  using (lectern.is_member());
create policy seminary_pages_update on lectern.seminary_pages for update
  using (lectern.is_admin())
  with check (lectern.is_admin());
-- No INSERT policy: the page set is fixed here (seeded below); adding a page
-- is a migration-level decision. No DELETE (ADR-002).
revoke insert, delete on lectern.seminary_pages from authenticated;

create trigger seminary_pages_updated_at
  before update on lectern.seminary_pages
  for each row execute function lectern.set_updated_at();

insert into lectern.seminary_pages (slug, content_md) values ('about', '');

-- ── 2. seminary_resources ────────────────────────────────────────────────────
-- course_resources' shape minus course_id; staff-writable, member-readable.

create table lectern.seminary_resources (
  id uuid primary key default gen_random_uuid(),
  kind lectern.attachment_kind not null,
  title text not null,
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

create index seminary_resources_sort_idx
  on lectern.seminary_resources (sort_order, created_at);

alter table lectern.seminary_resources enable row level security;

create policy seminary_resources_select on lectern.seminary_resources for select
  using (deleted_at is null and lectern.is_member());
create policy seminary_resources_insert on lectern.seminary_resources for insert
  with check (lectern.is_staff());
create policy seminary_resources_update on lectern.seminary_resources for update
  using (deleted_at is null and lectern.is_staff())
  with check (lectern.is_staff());
-- Metadata edits (title/author/sort) allowed; deleted rows locked (008 style).
revoke delete on lectern.seminary_resources from authenticated;

-- ── 3. course_resources.requirement ─────────────────────────────────────────
-- "Required vs suggested materials" (the client). Default keeps every existing row
-- meaning what it meant ("suggested" — nothing silently becomes mandatory).

alter table lectern.course_resources
  add column requirement text not null default 'suggested'
  check (requirement in ('required', 'suggested'));

-- Editing the flag rides 008's course_resources_update policy (instructor,
-- non-deleted rows) — no new grant needed.

-- ── 4. announcements ─────────────────────────────────────────────────────────
-- course_id NULL  → seminary-wide (any staff posts; every member reads).
-- course_id set   → course announcement (that course's instructor posts;
--                   course readers read).

create table lectern.announcements (
  id uuid primary key default gen_random_uuid(),
  course_id uuid references lectern.courses (id) on delete cascade,
  author_id uuid not null references lectern.profiles (id),
  title text not null,
  body_md text not null default '',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index announcements_course_idx
  on lectern.announcements (course_id, created_at desc);

alter table lectern.announcements enable row level security;

create policy announcements_select on lectern.announcements for select
  using (
    deleted_at is null
    and (
      (course_id is null and lectern.is_member())
      or (course_id is not null and lectern.can_read_course(course_id))
      or lectern.is_staff()
    )
  );
create policy announcements_insert on lectern.announcements for insert
  with check (
    author_id = auth.uid()
    and (
      (course_id is null and lectern.is_staff())
      or (course_id is not null and lectern.is_course_instructor(course_id))
    )
  );
-- No UPDATE policy: an announcement is a posted record — post a correction or
-- soft-delete and repost. No DELETE (ADR-002).
revoke update, delete on lectern.announcements from authenticated;

-- ── Storage policies for the seminary/ prefix ────────────────────────────────
-- seminary/{ts}-{filename} (lib/storage-paths.ts seminaryResourcePath).
-- SELECT = any approved member (signed-URL download authz); INSERT = staff.
-- No update/delete storage policies (ADR-002).

create policy lectern_storage_seminary_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'seminary'
    and lectern.is_member()
  );

create policy lectern_storage_seminary_insert on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'seminary'
    and lectern.is_staff()
  );

-- ── soft_delete: add seminary_resource + announcement branches ───────────────
-- LESSON LEARNED (010/013 headers): soft_delete() is whatever migration
-- REPLACED it LAST — this copies 013's COMPLETE body (every branch: course,
-- lesson, lesson_attachment, assignment, quiz, quiz_question, quiz_option with
-- its two guards, discussion_thread, discussion_reply, course_resource,
-- cohort, course_excerpt) and adds seminary_resource + announcement.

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

  elsif p_kind = 'seminary_resource' then
    update lectern.seminary_resources sr
    set deleted_at = now()
    where sr.id = p_id and sr.deleted_at is null
      and lectern.is_staff();
    return found;

  elsif p_kind = 'announcement' then
    update lectern.announcements an
    set deleted_at = now()
    where an.id = p_id and an.deleted_at is null
      and (
        an.author_id = v_uid
        or (an.course_id is null and lectern.is_admin())
        or (an.course_id is not null and lectern.is_course_instructor(an.course_id))
      );
    return found;
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;
