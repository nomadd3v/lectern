-- 041_lectern_info_requests.sql
-- "Request info": a lightweight first step before the full application. A visitor
-- leaves name + email (+ optional phone) and a consent tick; staff follow up.
-- The Nov 10-15 2026 ad run drove ~2,000 clicks and no submitted applications, so the
-- full form was too big a first ask.
--
--   * lectern.info_requests   one row per request (tenant-scoped, staff-readable)
--   * submit_info_request(...)   the ONLY write path; security definer, callable by anon
--
-- Same shape as link_hits (024/039): the visitor is anonymous, so there is NO insert
-- policy and anon gets no table privileges. The RPC pins the columns it writes, derives
-- tenant_id from request_tenant_id() (the x-tenant-slug header), re-validates every input
-- and requires the consent flag. `source` is the first-touch ign_src cookie value,
-- re-validated by the app and again here (same CHECK as applications.source, 040).
--
-- ADR-002 posture: no in-app hard delete. No DELETE policy, DELETE revoked from every
-- API role; deleted_at supports console-only cleanup. No soft_delete branch: nothing
-- in the app deletes these. No UPDATE policy either: rows are write-once from the app.
--
-- Deploy order: apply this migration BEFORE merging the code (the form calls the RPC).
-- Rollback: supabase/rollback/041_lectern_info_requests.down.sql.

create table lectern.info_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default lectern.default_tenant_id()
    constraint info_requests_tenant_id_fkey references lectern.tenants(id),
  full_name text not null check (char_length(full_name) between 2 and 120),
  email text not null check (char_length(email) between 5 and 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone is null or char_length(phone) between 7 and 40),
  -- First-touch ad source, '<slug>' or '<slug>:<variant>' (mirrors applications.source).
  source text
    constraint info_requests_source_check
    check (source is null or (char_length(source) <= 64 and source ~ '^[a-z0-9:-]+$')),
  -- When the visitor ticked the consent line; required, so never null.
  consented_at timestamptz not null default now(),
  -- Meta Pixel/CAPI dedupe id for this request's Contact event.
  event_id text check (event_id is null or char_length(event_id) <= 80),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index info_requests_tenant_id_idx on lectern.info_requests (tenant_id);
create index info_requests_created_idx
  on lectern.info_requests (tenant_id, created_at desc)
  where deleted_at is null;

alter table lectern.info_requests enable row level security;

-- Staff (admin + instructor, the same people who get the notification) read.
create policy info_requests_select on lectern.info_requests
  for select using (lectern.is_staff() and deleted_at is null);

-- Tenant isolation, identical to the policy 039 puts on every table.
create policy tenant_isolation on lectern.info_requests
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));

-- No INSERT / UPDATE / DELETE policy. Belt and braces on the grants too (001's default
-- privileges would otherwise hand them out).
revoke all on lectern.info_requests from anon;
revoke insert, update, delete on lectern.info_requests from authenticated;

create or replace function lectern.submit_info_request(
  p_full_name text,
  p_email text,
  p_phone text default null,
  p_source text default null,
  p_consent boolean default false,
  p_event_id text default null)
returns void language plpgsql security definer set search_path = 'lectern', 'public' as $$
declare
  v_tenant uuid := lectern.request_tenant_id();
  v_name text := btrim(p_full_name);
  v_email text := lower(btrim(p_email));
  v_phone text := nullif(btrim(p_phone), '');
begin
  if v_tenant is null then
    raise exception 'unknown tenant';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'consent required';
  end if;
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'invalid name';
  end if;
  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid email';
  end if;

  insert into lectern.info_requests (tenant_id, full_name, email, phone, source, event_id)
  values (
    v_tenant,
    v_name,
    v_email,
    left(v_phone, 40),
    -- A malformed source is dropped, never allowed to fail the insert.
    case when p_source ~ '^[a-z0-9:-]+$' and char_length(p_source) <= 64 then p_source else null end,
    left(p_event_id, 80)
  );
end;
$$;

revoke all on function lectern.submit_info_request(text, text, text, text, boolean, text) from public;
grant execute on function lectern.submit_info_request(text, text, text, text, boolean, text)
  to anon, authenticated;
