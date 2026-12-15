-- 055_lectern_pdf_rendition DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Drops the rendition pointers (the PDFs stay in storage, unreferenced; viewer falls back to Microsoft).
-- Deploy the code revert first (pages select this column).
begin;
set local lock_timeout = '5s';

alter table lectern.lesson_attachments drop column if exists pdf_rendition_path;
alter table lectern.course_resources   drop column if exists pdf_rendition_path;
alter table lectern.seminary_resources drop column if exists pdf_rendition_path;

notify pgrst, 'reload schema';
commit;
