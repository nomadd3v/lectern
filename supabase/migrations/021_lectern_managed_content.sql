-- 021_lectern_managed_content.sql
-- Spike (managed content). Append-only versions = ADR-002-aligned backup; no
-- soft_delete branch yet — pages are never deleted in v1; revisit before GA.
--
-- Managed content: hardcoded page copy becomes admin-editable text slots.
-- HEAD content per page region lives in `managed_pages.content` (jsonb map
-- {slotId: text}); every save also appends an immutable row to
-- `managed_page_versions` — that append IS the "automatic backup". Rollback
-- is a NEW version copying an old one forward; history is never mutated or
-- pruned. Slot manifests + guardian validation are owned by other agents
-- (lib/managed-content/registry.ts, lib/managed-content/guardian.ts); this
-- migration only owns persistence.
--
-- RLS predicate copied from 015's seminary_pages (the exact analog: a
-- slug-keyed, admin-editable, member-readable content table) —
-- lectern.is_member() for read, lectern.is_admin() for write.

-- ── managed_pages (HEAD) ─────────────────────────────────────────────────────

create table lectern.managed_pages (
  slug text primary key,
  content jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references lectern.profiles (id)
);

alter table lectern.managed_pages enable row level security;

-- SELECT: any approved profile (any role) — same predicate as seminary_pages.
create policy managed_pages_select on lectern.managed_pages for select
  using (lectern.is_member());

-- INSERT/UPDATE: admin-only (admins own managed-content editing).
create policy managed_pages_insert on lectern.managed_pages for insert
  with check (lectern.is_admin());
create policy managed_pages_update on lectern.managed_pages for update
  using (lectern.is_admin())
  with check (lectern.is_admin());

-- Explicit DELETE posture: pages are never deleted in v1 (no soft_delete
-- branch yet — see header). Revoke the migration-001 default grant.
revoke delete on lectern.managed_pages from authenticated, anon;

create trigger managed_pages_updated_at
  before update on lectern.managed_pages
  for each row execute function lectern.set_updated_at();

-- ── managed_page_versions (append-only history / "automatic backup") ────────

create table lectern.managed_page_versions (
  id uuid primary key default gen_random_uuid(),
  slug text not null references lectern.managed_pages (slug),
  content jsonb not null,
  note text,
  author_id uuid references lectern.profiles (id),
  created_at timestamptz not null default now()
);

create index managed_page_versions_slug_idx
  on lectern.managed_page_versions (slug, created_at desc);

alter table lectern.managed_page_versions enable row level security;

-- SELECT/INSERT: admin-only (version history carries the same audit-only
-- sensitivity as the pages it backs). No UPDATE policy, no DELETE policy —
-- append-only is enforced structurally: Postgres has no path to mutate or
-- remove a row once RLS ships without those policies.
create policy managed_page_versions_select on lectern.managed_page_versions
  for select using (lectern.is_admin());
create policy managed_page_versions_insert on lectern.managed_page_versions
  for insert with check (lectern.is_admin());

-- Explicit posture: append-only, ever. Revoke the migration-001 default
-- grants for both UPDATE and DELETE — the absence of policies already blocks
-- them under RLS, but the grant revoke matches 015/announcements'
-- belt-and-suspenders idiom and holds even if RLS were ever disabled.
revoke update, delete on lectern.managed_page_versions from authenticated, anon;
