-- 031_lectern_staff_attach_documents.sql
-- Mark (2026-09-06): applicants forget their diploma, then email it to him, and
-- nothing lets staff put it on the application. Storage INSERT under
-- applications/{userId}/ was owner-only; let staff upload into any applicant's
-- folder too. SELECT already covers staff (027). Still no update/delete
-- (ADR-002) — a wrong file is superseded by attaching a new one, never removed.

drop policy lectern_storage_applications_insert on storage.objects;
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
