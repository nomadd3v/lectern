-- 060_lectern_member_directory.sql
-- Step 1 of 2 of the profiles PII fix (QA sweep 2026-12-10, product decision: "Hide from
-- non-staff"). Adds a name-only directory of approved members so students keep
-- seeing names/avatars (instructor lines, discussion and announcement authors)
-- once 061 stops non-staff reading other people's profiles rows (and so their
-- email). Additive only: no policy or grant on profiles changes here.
--
-- The view runs with its owner's rights (security_invoker off) so it can read
-- profiles past RLS; it therefore re-implements isolation itself:
--   * only the caller's own tenant (current_tenant_id(), from the caller's profile)
--   * only when the caller is an approved member (member_role() not null)
--   * only approved profiles, plus exactly the extra rows staff could already
--     read in profiles (admins: all; instructors: students in any status), so a
--     page shared by staff and students shows staff the same names as before
--   * only non-PII columns (never email)
-- PostgREST resolves embeds through it via the base-table FKs, e.g.
--   member_directory!discussion_threads_author_id_fkey(full_name).
-- Read-only: no insert/update/delete grant to anyone.
-- Deploy order: apply BEFORE merging the code that embeds it.
-- Rollback: supabase/rollback/060_lectern_member_directory.down.sql.
create or replace view lectern.member_directory
  with (security_invoker = false, security_barrier = true) as
  select p.id, p.tenant_id, p.full_name, p.avatar_url, p.role
  from lectern.profiles p
  where p.tenant_id = lectern.current_tenant_id()
    and lectern.member_role() is not null
    and (p.status = 'approved'
         or lectern.is_admin()
         or (lectern.is_staff() and p.role = 'student'));

comment on view lectern.member_directory is
  'Name-only directory of approved members in the caller''s tenant (no email). Migration 060.';

revoke all on lectern.member_directory from public, anon, authenticated;
grant select on lectern.member_directory to authenticated, service_role;

notify pgrst, 'reload schema';
