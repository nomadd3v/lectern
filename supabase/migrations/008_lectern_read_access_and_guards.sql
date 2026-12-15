-- 008_lectern_read_access_and_guards.sql
-- Gap-sweep fixes at the database layer:
--   1. Alumni read access: a completed enrollment (completed_at stamped,
--      ADR-005) grants permanent READ-ONLY access to the course and its
--      content, regardless of course status or enrollment status. Fixes
--      transcripts and certificates silently vanishing for the student when
--      their course is archived/unpublished or they are dropped
--      (courses_select previously required published + active enrollment,
--      and the grade math reads assignments/quizzes through the same gate).
--      Write paths are untouched: inserts/updates stay on can_access_course,
--      is_enrolled, and the RPCs — alumni access is read-only by construction.
--   2. Thread pinning becomes staff-only at the database layer (rule 16):
--      the author-may-update policy also covered `pinned`, so students could
--      pin their own threads via direct PostgREST.
--   3. course_resources gains UPDATE (metadata edits) with 007's
--      anti-resurrection posture — 005 revoked UPDATE entirely, which also
--      made every metadata typo permanent (delete + re-upload).

-- ── 1a. Helpers (SECURITY DEFINER like the rest of the RLS backbone) ─────────

create function lectern.has_completed(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from lectern.enrollments e
    join lectern.courses c on c.id = e.course_id
    where e.course_id = cid and e.student_id = auth.uid()
      and e.completed_at is not null
      and c.deleted_at is null
  );
$$;

-- READ access: everything can_access_course grants, plus completed alumni.
-- For SELECT policies (and storage download authz) ONLY — write policies
-- keep can_access_course / is_enrolled.
create function lectern.can_read_course(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select lectern.can_access_course(cid) or lectern.has_completed(cid);
$$;

-- ── 1b. The courses row itself ───────────────────────────────────────────────

drop policy courses_select on lectern.courses;
create policy courses_select on lectern.courses for select
  using (
    deleted_at is null
    and (
      lectern.is_staff()
      or (status = 'published' and lectern.is_enrolled(id))
      or lectern.has_completed(id)
    )
  );

-- ── 1c. Content SELECT policies: can_access_course → can_read_course ────────
-- Same shapes as 003/005; only the helper changes.

drop policy lessons_select on lectern.lessons;
create policy lessons_select on lectern.lessons for select
  using (deleted_at is null and lectern.can_read_course(course_id));

drop policy lesson_attachments_select on lectern.lesson_attachments;
create policy lesson_attachments_select on lectern.lesson_attachments for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.lessons l
      where l.id = lesson_id and l.deleted_at is null
        and lectern.can_read_course(l.course_id)
    )
  );

drop policy assignments_select on lectern.assignments;
create policy assignments_select on lectern.assignments for select
  using (deleted_at is null and lectern.can_read_course(course_id));

drop policy quizzes_select on lectern.quizzes;
create policy quizzes_select on lectern.quizzes for select
  using (deleted_at is null and lectern.can_read_course(course_id));

drop policy quiz_questions_select on lectern.quiz_questions;
create policy quiz_questions_select on lectern.quiz_questions for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.quizzes q
      where q.id = quiz_id and q.deleted_at is null
        and lectern.can_read_course(q.course_id)
    )
  );

drop policy quiz_options_select on lectern.quiz_options;
create policy quiz_options_select on lectern.quiz_options for select
  using (exists (
    select 1 from lectern.quiz_questions qq
    join lectern.quizzes q on q.id = qq.quiz_id
    where qq.id = question_id
      and qq.deleted_at is null and q.deleted_at is null
      and lectern.can_read_course(q.course_id)
  ));

drop policy discussion_threads_select on lectern.discussion_threads;
create policy discussion_threads_select on lectern.discussion_threads for select
  using (deleted_at is null and lectern.can_read_course(course_id));

drop policy discussion_replies_select on lectern.discussion_replies;
create policy discussion_replies_select on lectern.discussion_replies for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.discussion_threads t
      where t.id = thread_id and t.deleted_at is null
        and lectern.can_read_course(t.course_id)
    )
  );

drop policy course_resources_select on lectern.course_resources;
create policy course_resources_select on lectern.course_resources for select
  using (deleted_at is null and lectern.can_read_course(course_id));

-- ── 1d. Storage download authz mirrors the table policies ────────────────────

drop policy lectern_storage_select on storage.objects;
create policy lectern_storage_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (
      (
        (storage.foldername(name))[1] = 'materials'
        and lectern.can_read_course(((storage.foldername(name))[2])::uuid)
      )
      or (
        (storage.foldername(name))[1] = 'submissions'
        and (
          (storage.foldername(name))[4] = auth.uid()::text
          or lectern.is_course_instructor(((storage.foldername(name))[2])::uuid)
        )
      )
    )
  );

drop policy lectern_storage_resources_select on storage.objects;
create policy lectern_storage_resources_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'resources'
    and lectern.can_read_course(((storage.foldername(name))[2])::uuid)
  );

-- ── 2. Pinning is staff-only (mirrors protect_profile_fields) ────────────────
-- WITH CHECK can't compare OLD vs NEW; a trigger can. auth.uid() IS NULL =
-- direct SQL (postgres/service_role) — allowed for console/seeding.

create function lectern.protect_thread_pinned() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and new.pinned is distinct from old.pinned
     and not lectern.is_course_instructor(new.course_id) then
    raise exception 'only course staff can pin or unpin threads';
  end if;
  return new;
end;
$$;

create trigger protect_thread_pinned
  before update on lectern.discussion_threads
  for each row execute function lectern.protect_thread_pinned();

-- ── 3. course_resources metadata edits (title/author/url) ────────────────────
-- Anti-resurrection split per 007: no editing already-deleted rows, and the
-- SELECT policy blocks UPDATEs that try to set deleted_at (the NEW row would
-- be invisible to the updater). Hard delete stays console-only (ADR-002).

grant update on lectern.course_resources to authenticated;

create policy course_resources_update on lectern.course_resources for update
  using (deleted_at is null and lectern.is_course_instructor(course_id))
  with check (lectern.is_course_instructor(course_id));
