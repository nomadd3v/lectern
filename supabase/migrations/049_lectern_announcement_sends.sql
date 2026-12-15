-- 049_lectern_announcement_sends.sql
-- Send log for one-time announcement emails (scripts/send-restructure-announcement.ts).
-- One row per (tenant, announcement, email) once a send has been CLAIMED. The unique key is the
-- idempotency guard: a re-run, or two overlapping runs, cannot mail the same person twice.
-- `id` doubles as the unsubscribe-token subject for the mail (see lib/drip-unsubscribe.ts), so a
-- recipient with no info-request or application row (a student) can still unsubscribe.
--
-- Service-role only, exactly like drip_sends (045): RLS on with only the restrictive tenant_isolation
-- policy, no grant for anon or authenticated, and NO DELETE policy or grant for any API role. The
-- sender itself (service role) removes a claim only when its send failed, so the next run retries.
--
-- ADDITIVE ONLY. FILE ONLY: not applied by the build agent. Rollback:
-- supabase/rollback/049_lectern_announcement_sends.down.sql.

create table lectern.announcement_sends (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null
    constraint announcement_sends_tenant_id_fkey references lectern.tenants(id),
  announcement text not null check (char_length(announcement) between 1 and 80),
  email text not null check (char_length(email) between 5 and 254 and email = lower(email)),
  sent_at timestamptz not null default now(),
  unique (tenant_id, announcement, email)
);

create index announcement_sends_tenant_idx on lectern.announcement_sends (tenant_id);

alter table lectern.announcement_sends enable row level security;

create policy tenant_isolation on lectern.announcement_sends
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));

-- Service role only. (001's default privileges would otherwise hand this out.)
revoke all on lectern.announcement_sends from anon, authenticated;
