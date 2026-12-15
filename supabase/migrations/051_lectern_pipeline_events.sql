-- 051_lectern_pipeline_events.sql
-- Admissions pipeline contact log (ADR-026, /admin/pipeline). One row per thing staff did about a
-- person: a call or text logged by hand, a note, an apply-link email sent from the page, or an
-- archive / restore of someone who has NO profile (archive_profile, 050, cannot reach them).
-- Keyed by lower-cased email because info-request leads have no profile.
--
--   kinds:    contacted | note | apply_link_sent | lead_archived | lead_restored
--   channels: call | text | email | in_person | other (or null)
--
-- Access: admins only (select + insert). Reads exclude deleted rows. Inserts must name
-- yourself as created_by.
--
-- ADR-002 posture: APPEND-ONLY. No UPDATE or DELETE policy, UPDATE and DELETE revoked from every
-- API role. A wrong entry is corrected by a newer one. deleted_at exists for console-only
-- cleanup; there is no soft_delete branch because nothing in the app removes these.
--
-- ADDITIVE ONLY: one new table, touches no existing object. Review before applying to a production database.
-- Rollback: supabase/rollback/051_lectern_pipeline_events.down.sql (holds only staff notes).

begin;
set local lock_timeout = '5s';

create table lectern.pipeline_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default lectern.default_tenant_id()
    constraint pipeline_events_tenant_id_fkey references lectern.tenants(id),
  email text not null check (char_length(email) between 5 and 254 and email = lower(email)),
  kind text not null check (kind in ('contacted', 'note', 'apply_link_sent', 'lead_archived', 'lead_restored')),
  channel text check (channel is null or channel in ('call', 'text', 'email', 'in_person', 'other')),
  note text check (note is null or char_length(note) <= 500),
  occurred_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index pipeline_events_tenant_email_idx
  on lectern.pipeline_events (tenant_id, email, occurred_at desc)
  where deleted_at is null;

alter table lectern.pipeline_events enable row level security;

create policy pipeline_events_select on lectern.pipeline_events
  for select using (lectern.is_admin() and deleted_at is null);

create policy pipeline_events_insert on lectern.pipeline_events
  for insert with check (lectern.is_admin() and created_by = auth.uid());

-- Tenant isolation, identical to the policy 039 puts on every table.
create policy tenant_isolation on lectern.pipeline_events
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));

-- 001's default privileges would otherwise hand out everything.
revoke all on lectern.pipeline_events from anon;
revoke update, delete on lectern.pipeline_events from authenticated;

notify pgrst, 'reload schema';

commit;
