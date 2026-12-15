-- Rollback for 050_lectern_archive_profiles.sql. Restores 039's protect_profile_fields,
-- drops the RPCs and the two columns. Archived users keep status 'rejected' (restore them
-- first if you want them back in the pending/approved flow). Deploy the code revert first.
begin;
set local lock_timeout = '5s';

drop function if exists lectern.archive_profile(uuid);
drop function if exists lectern.restore_profile(uuid);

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
  return new;
end;
$$;

drop index if exists lectern.profiles_archived_idx;
alter table lectern.profiles
  drop column if exists archived_by,
  drop column if exists archived_at;

notify pgrst, 'reload schema';
commit;
