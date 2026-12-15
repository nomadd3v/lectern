-- Rollback for 043. Restores the pre-043 applications/ storage policies (027 select,
-- 031 insert), and removes the course-admin-column trigger and the in-flight unique indexes.
drop index if exists lectern.registration_payments_one_open_reg;
drop index if exists lectern.registration_payments_one_open_course;

drop trigger if exists courses_guard_admin_columns on lectern.courses;
drop function if exists lectern.guard_course_admin_columns();

drop policy if exists lectern_storage_applications_select on storage.objects;
create policy lectern_storage_applications_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'applications'
    and (
      (storage.foldername(name))[2] = auth.uid()::text
      or lectern.is_staff()
    )
  );

drop policy if exists lectern_storage_applications_insert on storage.objects;
create policy lectern_storage_applications_insert on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'applications'
    and (
      (storage.foldername(name))[2] = auth.uid()::text
      or lectern.is_staff()
    )
  );
