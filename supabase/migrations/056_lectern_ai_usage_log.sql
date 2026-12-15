-- 056_lectern_ai_usage_log.sql
-- Spend guard for the metered AI lane (ADR-007 addendum 2026-12-10). One row per AI-backed
-- server action: how many model calls it made, tokens, and an estimated cost. The per-day call
-- cap reads this table (a serverless instance cannot hold a counter), so it must be persistent.
--
-- Access: staff insert their own rows, admins read. Append-only (ADR-002): UPDATE and DELETE are
-- revoked from every API role and there is no policy for either.
--
-- ADDITIVE ONLY: one new table, touches no existing object.
-- Rollback: supabase/rollback/056_lectern_ai_usage_log.down.sql (holds only usage counters).

begin;
set local lock_timeout = '5s';

create table lectern.ai_usage_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default lectern.default_tenant_id()
    constraint ai_usage_log_tenant_id_fkey references lectern.tenants(id),
  user_id uuid not null default auth.uid(),
  course_id uuid,
  task text not null check (char_length(task) <= 60),
  calls integer not null default 0 check (calls >= 0),
  input_chars integer not null default 0 check (input_chars >= 0),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_usd numeric(10,5) not null default 0 check (cost_usd >= 0),
  model text,
  ok boolean not null default true,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index ai_usage_log_tenant_created_idx
  on lectern.ai_usage_log (tenant_id, created_at desc);

alter table lectern.ai_usage_log enable row level security;

create policy ai_usage_log_select on lectern.ai_usage_log
  for select using ((lectern.is_admin() or user_id = auth.uid()) and deleted_at is null);

-- The daily cap is tenant-wide, so staff must be able to SUM everyone's rows; that goes through
-- this definer function (returns one integer, exposes no rows).
create policy ai_usage_log_insert on lectern.ai_usage_log
  for insert with check (lectern.is_staff() and user_id = auth.uid());

create function lectern.ai_calls_last_24h() returns integer
  language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(calls), 0)::integer
  from lectern.ai_usage_log
  where tenant_id = lectern.request_tenant_id()
    and created_at > now() - interval '24 hours'
    and deleted_at is null
    and lectern.is_staff();
$$;
revoke all on function lectern.ai_calls_last_24h() from public, anon;
grant execute on function lectern.ai_calls_last_24h() to authenticated;

-- Tenant isolation, identical to the policy 039 puts on every table.
create policy tenant_isolation on lectern.ai_usage_log
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));

revoke all on lectern.ai_usage_log from anon;
revoke update, delete on lectern.ai_usage_log from authenticated;

notify pgrst, 'reload schema';

commit;
