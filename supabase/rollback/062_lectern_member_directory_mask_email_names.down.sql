-- 062_lectern_member_directory_mask_email_names DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Restores the 060 view body (unmasked full_name).
begin;
set local lock_timeout = '5s';
create or replace view lectern.member_directory
  with (security_invoker = false, security_barrier = true) as
  select p.id, p.tenant_id, p.full_name, p.avatar_url, p.role
  from lectern.profiles p
  where p.tenant_id = lectern.current_tenant_id()
    and lectern.member_role() is not null
    and (p.status = 'approved'
         or lectern.is_admin()
         or (lectern.is_staff() and p.role = 'student'));
notify pgrst, 'reload schema';
commit;
