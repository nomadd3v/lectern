-- 045_lectern_drip.sql
-- Weekly email drip for "Request info" leads (ADR-023). Two service-role-only tables:
--
--   * lectern.email_suppressions  one row per (tenant, email) that unsubscribed. Keyed by
--                                    EMAIL, not by info request, so a person who unsubscribes
--                                    stays unsubscribed if they submit the form again.
--   * lectern.drip_sends          one row per (lead, step) once a step has been CLAIMED/sent.
--                                    A lead is an info_requests row or a quick-start applications
--                                    row (lead_kind says which, so no FK). The unique key is the
--                                    idempotency guard: overlapping cron runs cannot send a step twice.
--
-- Both are written and read only by the server (service role: the cron route and the
-- unsubscribe route). No policy, no grant for anon or authenticated. RLS is on with only the
-- restrictive tenant_isolation policy, so even a misconfigured grant exposes nothing.
--
-- ADR-002 posture: no in-app hard delete of leads. drip_sends rows are deleted ONLY by the
-- cron route itself, to release a claim when the send failed (so the step retries next run).
-- That is service-role only; no DELETE policy or grant is added for any API role.
--
-- ADDITIVE ONLY: no existing table, policy or function is touched.
-- Applied to abcdefghijklmnopqrst 2026-12-05; types regenerated.
-- Rollback: supabase/rollback/045_lectern_drip.down.sql.

create table lectern.email_suppressions (
  tenant_id uuid not null
    constraint email_suppressions_tenant_id_fkey references lectern.tenants(id),
  email text not null check (char_length(email) between 5 and 254 and email = lower(email)),
  reason text not null default 'unsubscribe',
  created_at timestamptz not null default now(),
  primary key (tenant_id, email)
);

create table lectern.drip_sends (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null
    constraint drip_sends_tenant_id_fkey references lectern.tenants(id),
  lead_kind text not null check (lead_kind in ('info_request', 'application')),
  lead_id uuid not null,
  step smallint not null check (step between 1 and 3),
  sent_at timestamptz not null default now(),
  unique (lead_kind, lead_id, step)
);

create index drip_sends_tenant_idx on lectern.drip_sends (tenant_id);

alter table lectern.email_suppressions enable row level security;
alter table lectern.drip_sends enable row level security;

-- Tenant isolation, identical to the policy 039 puts on every table.
create policy tenant_isolation on lectern.email_suppressions
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));
create policy tenant_isolation on lectern.drip_sends
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));

-- Service role only. (001's default privileges would otherwise hand these out.)
revoke all on lectern.email_suppressions from anon, authenticated;
revoke all on lectern.drip_sends from anon, authenticated;
