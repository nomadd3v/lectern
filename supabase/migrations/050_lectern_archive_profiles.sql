-- 050_lectern_archive_profiles.sql
-- Archive users (owner request, 2026-12-08). "Rejected" had come to mean dropped, deleted,
-- spam and test accounts, which clutters /admin/users. Hard delete is forbidden in-app
-- (ADR-002), so a profile gets an archive flag instead: hidden from the staff lists, no
-- access, fully restorable. Nothing is deleted; enrolments, payments, grades and
-- certificates are untouched.
--
-- DESIGN
--  * archive_profile(p_id) / restore_profile(p_id) are the ONLY app write path. Both are
--    security definer, admin-only (is_admin() is tenant-scoped) and carry an explicit
--    tenant predicate, like decide_application (039). A direct UPDATE of the two new
--    columns is refused for every non-service caller by protect_profile_fields below, so
--    archived_by cannot be forged and an instructor (who may UPDATE student rows under
--    028) or the user themself cannot archive / un-archive anyone.
--  * Archiving ALSO sets status = 'rejected'. member_role() (039) and requireApproved()
--    both key on status = 'approved', so access is removed at the RLS layer with no policy
--    change, and every existing "status = approved" roster / recipient query drops the
--    person automatically. lib/auth.ts additionally refuses archived profiles
--    (defence in depth against a later re-approve while still archived).
--  * Restore clears archived_at / archived_by only. Status stays 'rejected'; staff re-approve
--    deliberately from the members list.
--  * An admin cannot archive themself (RPC) and the guard also refuses a direct self-archive.
--  * No policy changes: profiles_select / profiles_update (028) and tenant_isolation (039)
--    are untouched. The RPCs run as definer, so the "UPDATE into a state the updater cannot
--    SELECT" trap does not apply (admins SELECT every row of their tenant regardless).
begin;
set local lock_timeout = '5s';

alter table lectern.profiles
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid;

create index if not exists profiles_archived_idx
  on lectern.profiles (tenant_id, archived_at)
  where archived_at is not null;

-- protect_profile_fields: 039's body plus the archive columns (admins only, never self).
create or replace function lectern.protect_profile_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.tenant_id is distinct from old.tenant_id then
    raise exception 'tenant cannot be changed';
  end if;
  if auth.uid() is not null and not lectern.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'only admins can change role or approval status';
    end if;
    if new.status is distinct from old.status and not lectern.is_staff() then
      raise exception 'only admins can change role or approval status';
    end if;
  end if;
  if auth.uid() is not null
     and (new.archived_at is distinct from old.archived_at
          or new.archived_by is distinct from old.archived_by) then
    if not lectern.is_admin() then
      raise exception 'only admins can archive or restore users';
    end if;
    if new.id = auth.uid() then
      raise exception 'you cannot archive yourself';
    end if;
  end if;
  return new;
end;
$$;

create or replace function lectern.archive_profile(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := lectern.current_tenant_id();
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if not lectern.is_admin() then
    raise exception 'only admins can archive users';
  end if;
  if p_id = v_uid then
    raise exception 'you cannot archive yourself';
  end if;
  update lectern.profiles
  set archived_at = now(),
      archived_by = v_uid,
      status = 'rejected'
  where id = p_id
    and tenant_id = v_tenant
    and archived_at is null;
  return found;
end;
$$;

create or replace function lectern.restore_profile(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := lectern.current_tenant_id();
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if not lectern.is_admin() then
    raise exception 'only admins can restore users';
  end if;
  update lectern.profiles
  set archived_at = null,
      archived_by = null
  where id = p_id
    and tenant_id = v_tenant
    and archived_at is not null;
  return found;
end;
$$;

revoke all on function lectern.archive_profile(uuid) from public, anon;
revoke all on function lectern.restore_profile(uuid) from public, anon;
grant execute on function lectern.archive_profile(uuid) to authenticated;
grant execute on function lectern.restore_profile(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
