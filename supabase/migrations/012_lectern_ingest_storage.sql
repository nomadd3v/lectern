-- 012_lectern_ingest_storage.sql
-- APPLY PENDING APPROVAL (orchestrator applies)
--
-- Storage policies for the authoring "Import" tab intake prefix (P3.2/P3.3):
--   ingest/{course_id}/{ts}-{filename}   (lib/storage-paths.ts → ingestPath)
-- Files land browser→Storage here, then the server reads them FROM Storage via
-- lib/ingest/read-from-storage.ts (readIngestFile validates the same
-- `ingest/{course_id}/` prefix) — never from a request body (Vercel body limit).
--
-- Backward-compatible: a NEW prefix with ADDITIVE policies only. Nothing here
-- touches the materials/submissions (002) or resources (005) storage policies,
-- so the currently-deployed app is unaffected until the Import UI ships.
--
-- Authz: INSERT + SELECT for the course's instructor/admin only, via the same
-- lectern.is_course_instructor() helper the resources/ prefix (005) uses
-- (is_admin() OR the owning instructor). Students get NOTHING — ingestion is an
-- authoring-side surface. Per ADR-002 there are deliberately NO update or delete
-- storage policies for this prefix: intake objects are never mutated or removed
-- in-app (hard delete/restore is console-only).

create policy lectern_storage_ingest_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'ingest'
    and lectern.is_course_instructor(((storage.foldername(name))[2])::uuid)
  );

create policy lectern_storage_ingest_insert on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'ingest'
    and lectern.is_course_instructor(((storage.foldername(name))[2])::uuid)
  );
