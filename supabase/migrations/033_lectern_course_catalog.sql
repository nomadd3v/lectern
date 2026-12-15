-- 033 — Public course catalog for approved members.
--
-- Until now a student saw only the courses they were enrolled in (008's
-- courses_select: published AND is_enrolled). product decision 2026-09-14: students
-- should be able to browse EVERY published course and read its syllabus —
-- so they can decide what to take next — without being enrolled in it.
--
-- The split is deliberate and narrow. "Browse" opens exactly three things:
--   courses (the card + title + description)
--   course_resources (the syllabus and reading list)
--   the resources/ folder in Storage (so the syllabus actually downloads —
--     the metadata row alone would render a filename that 403s)
--
-- Everything else — lessons, assignments, quizzes, discussions, grades,
-- materials/ in Storage — still routes through can_read_course(), which is
-- untouched. A browsing student sees the shelf, not the classroom.

create function lectern.can_browse_course(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select lectern.is_member()
    and exists (
      select 1 from lectern.courses c
      where c.id = cid and c.status = 'published' and c.deleted_at is null
    );
$$;

grant execute on function lectern.can_browse_course(uuid) to authenticated;

-- courses: staff see all; alumni keep completed-course access; everyone
-- approved may see any published course.
drop policy courses_select on lectern.courses;
create policy courses_select on lectern.courses for select
  using (
    deleted_at is null
    and (
      lectern.is_staff()
      or (status = 'published' and lectern.is_member())
      or lectern.has_completed(id)
    )
  );

drop policy course_resources_select on lectern.course_resources;
create policy course_resources_select on lectern.course_resources for select
  using (
    deleted_at is null
    and (
      lectern.can_read_course(course_id)
      or lectern.can_browse_course(course_id)
    )
  );

drop policy lectern_storage_resources_select on storage.objects;
create policy lectern_storage_resources_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'resources'
    and (
      lectern.can_read_course(((storage.foldername(name))[2])::uuid)
      or lectern.can_browse_course(((storage.foldername(name))[2])::uuid)
    )
  );
