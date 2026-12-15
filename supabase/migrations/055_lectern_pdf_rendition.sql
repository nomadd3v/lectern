-- 055_lectern_pdf_rendition.sql
-- pdf_rendition_path: storage path of a PDF copy of an Office attachment (pptx/xlsx/docx),
-- produced by scripts/office-renditions.mjs (LibreOffice headless). The viewer shows the PDF
-- natively (fast) instead of Microsoft's slow online viewer. Null = no rendition yet.
--
-- The rendition lives in the same bucket and the SAME folder as the original
-- (`<original path>.pdf`), so the existing storage SELECT policies (keyed on the folder
-- segments materials/ resources/ seminary/) authorize it for exactly the same readers.
-- No policy or grant changes: new nullable columns inherit the row-level select/update
-- policies and the restrictive tenant_isolation policy.
--
-- ADDITIVE ONLY: three nullable columns, no default, no backfill.
-- Rollback: supabase/rollback/055_lectern_pdf_rendition.down.sql

begin;
set local lock_timeout = '5s';

alter table lectern.lesson_attachments add column pdf_rendition_path text;
alter table lectern.course_resources   add column pdf_rendition_path text;
alter table lectern.seminary_resources add column pdf_rendition_path text;

notify pgrst, 'reload schema';
commit;
