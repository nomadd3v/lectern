-- 002_lectern_storage.sql
-- Private bucket + storage.objects policies. Path conventions (mirrored in
-- lib/storage-paths.ts — the single TS source of path construction):
--   materials/{course_id}/{lesson_id}/{filename}
--   submissions/{course_id}/{assignment_id}/{student_id}/{filename}
-- storage.objects is project-shared: every policy is scoped to this bucket
-- and prefixed lectern_.

insert into storage.buckets (id, name, public, file_size_limit)
values ('lectern', 'lectern', false, 52428800)
on conflict (id) do nothing;

-- SELECT: course materials for anyone with course access; submissions for the
-- owning student or course staff. Signed URLs are generated under the
-- requesting user's JWT, so these policies are the download authz.
create policy lectern_storage_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (
      (
        (storage.foldername(name))[1] = 'materials'
        and lectern.can_access_course(((storage.foldername(name))[2])::uuid)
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
        and lectern.is_enrolled(((storage.foldername(name))[2])::uuid)
      )
    )
  );

-- UPDATE (upsert/re-upload): same shape as insert.
create policy lectern_storage_update on storage.objects for update
  to authenticated
  using (
    bucket_id = 'lectern'
    and (
      (
        (storage.foldername(name))[1] = 'materials'
        and lectern.is_course_instructor(((storage.foldername(name))[2])::uuid)
      )
      or (
        (storage.foldername(name))[1] = 'submissions'
        and (storage.foldername(name))[4] = auth.uid()::text
        and lectern.is_enrolled(((storage.foldername(name))[2])::uuid)
      )
    )
  );

create policy lectern_storage_delete on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'lectern'
    and (
      (
        (storage.foldername(name))[1] = 'materials'
        and lectern.is_course_instructor(((storage.foldername(name))[2])::uuid)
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
