-- 042_lectern_rate_limits.sql
-- Rate limits for anonymous writes (audit 2026-11-29 M2 / plan P0-4).
--
--   * lectern.rate_limits        fixed-window counters (infrastructure, no tenant data;
--                                   RLS on with NO policies = unreachable for anon/authenticated)
--   * lectern.rate_limit_hit()   service_role only; used by the app (lib/rate-limit.ts)
--   * submit_info_request           now refuses (raises 'rate limited') past a per-email cap
--   * record_link_hit               now silently drops hits past a per-tenant cap
--                                   (the visitor's redirect must never fail)
--
-- Both RPCs are anon-callable straight from PostgREST and are also called by our
-- server (so they see the server's IP). Per-visitor IP limits are therefore enforced
-- in the app; submit_info_request keeps a per-email cap, record_link_hit a silent tenant-wide drop.
--
-- Deploy order: apply BEFORE merging the code (the code calls rate_limit_hit and
-- fails closed on quick-apply / request-info if it is missing).
-- Rollback: supabase/rollback/042_lectern_rate_limits.down.sql.

create table if not exists lectern.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
alter table lectern.rate_limits enable row level security;
revoke all on lectern.rate_limits from anon, authenticated;

-- true = allowed. Counts every attempt, including refused ones.
create or replace function lectern.rate_limit_hit(
  p_key text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = 'lectern' as $$
declare
  v_start timestamptz;
  v_hits integer;
begin
  if p_key is null or p_limit is null or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'invalid rate limit call';
  end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into lectern.rate_limits as r (key, window_start, hits)
  values (left(p_key, 200), v_start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;
  -- Opportunistic cleanup keeps the table small without a cron.
  if random() < 0.01 then
    delete from lectern.rate_limits where window_start < now() - interval '2 days';
  end if;
  return v_hits <= p_limit;
end;
$$;
revoke all on function lectern.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function lectern.rate_limit_hit(text, integer, integer) to service_role;

-- Client IP as PostgREST saw it (null when called from SQL / no header).
create or replace function lectern.request_client_ip()
returns text language sql stable set search_path = '' as $$
  select nullif(btrim(split_part(
    coalesce((nullif(current_setting('request.headers', true), '')::json) ->> 'x-forwarded-for', ''),
    ',', 1)), '')
$$;
revoke all on function lectern.request_client_ip() from public, anon, authenticated;

-- ── submit_info_request: add limits (body otherwise identical to 041) ────────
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

  -- Only a per-email cap here. No per-IP cap: server-originated calls all carry the
  -- server's egress IP (one shared bucket for every real visitor) and a direct caller
  -- can spoof the header. No tenant-wide REFUSING cap either: this RPC is anon-callable
  -- straight from PostgREST, so a refusing tenant bucket could be filled by anyone to
  -- lock real leads out. Per-visitor IP limits live in the app (lib/rate-limit.ts, real
  -- client IP); direct-PostgREST spam rows remain possible, as before 042.
  if not lectern.rate_limit_hit('rpc:info:email:' || v_tenant || ':' || v_email, 3, 3600) then
    raise exception 'rate limited';
  end if;

  insert into lectern.info_requests (tenant_id, full_name, email, phone, source, event_id)
  values (
    v_tenant,
    v_name,
    v_email,
    left(v_phone, 40),
    case when p_source ~ '^[a-z0-9:-]+$' and char_length(p_source) <= 64 then p_source else null end,
    left(p_event_id, 80)
  );
end;
$$;
revoke all on function lectern.submit_info_request(text, text, text, text, boolean, text) from public;
grant execute on function lectern.submit_info_request(text, text, text, text, boolean, text)
  to anon, authenticated;

-- ── record_link_hit: add limits (body otherwise identical to 040) ────────────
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
  -- Over the cap: drop the hit silently (the redirect must never fail).
  -- Tenant-wide flood backstop only (see submit_info_request for why no per-IP cap).
  if not lectern.rate_limit_hit('rpc:hit:tenant:' || v_tenant, 3000, 60) then
    return;
  end if;

  insert into lectern.link_hits (slug, referrer, user_agent, tenant_id, variant)
  values (
    p_slug,
    left(p_referrer, 512),
    left(p_user_agent, 512),
    v_tenant,
    case when p_variant ~ '^[a-z0-9-]{1,32}$' then p_variant else null end
  );
end;
$$;
revoke all on function lectern.record_link_hit(text, text, text, text) from public;
grant execute on function lectern.record_link_hit(text, text, text, text)
  to anon, authenticated;
