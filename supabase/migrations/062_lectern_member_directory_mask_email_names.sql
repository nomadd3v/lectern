-- 062_lectern_member_directory_mask_email_names.sql
-- Follow-up to 060/061 (QA sweep 2026-12-10). Signups that never gave a name
-- have profiles.full_name = their email address (17 rows on prod, one already
-- approved). member_directory returned that name to every member, which leaked
-- the email 061 just hid. Non-staff now get NULL for any name containing '@'
-- (pages already render a missing name safely); staff still see the raw value,
-- as they can read the email anyway. Columns, filter, grants unchanged.
-- Rollback: supabase/rollback/062_lectern_member_directory_mask_email_names.down.sql.
create or replace view lectern.member_directory
  with (security_invoker = false, security_barrier = true) as
  select p.id, p.tenant_id,
    case when lectern.is_staff() or position('@' in coalesce(p.full_name, '')) = 0
         then p.full_name end as full_name,
    p.avatar_url, p.role
  from lectern.profiles p
  where p.tenant_id = lectern.current_tenant_id()
    and lectern.member_role() is not null
    and (p.status = 'approved'
         or lectern.is_admin()
         or (lectern.is_staff() and p.role = 'student'));

notify pgrst, 'reload schema';
