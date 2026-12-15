-- Rollback for 042. Restores the 041 submit_info_request and 040 record_link_hit bodies
-- (they call rate_limit_hit, so they go first), then drops the rate-limit objects.
-- Grants on the two functions are unchanged by create or replace.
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

create or replace function lectern.record_link_hit(
  p_slug text, p_referrer text default null, p_user_agent text default null,
  p_variant text default null)
returns void language plpgsql security definer set search_path = 'lectern', 'public' as $$
declare
  v_tenant uuid := lectern.request_tenant_id();
begin
  if p_slug is null or char_length(p_slug) = 0 or char_length(p_slug) > 64 then
    return;
  end if;
  if v_tenant is null then
    return;
  end if;

  insert into lectern.link_hits (slug, referrer, user_agent, tenant_id, variant)
  values (
    p_slug,
    left(p_referrer, 512),
    left(p_user_agent, 512),
    v_tenant,
    -- A malformed variant is dropped, never allowed to fail the insert (and so
    -- the visitor's redirect): the table CHECK would otherwise raise.
    case when p_variant ~ '^[a-z0-9-]{1,32}$' then p_variant else null end
  );
end;
$$;

drop function if exists lectern.request_client_ip();
drop function if exists lectern.rate_limit_hit(text, integer, integer);
drop table if exists lectern.rate_limits;
