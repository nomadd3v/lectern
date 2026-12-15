-- Tuition plan elections — what a student INTENDS to pay and how.
--
-- Distinct from tuition_subscriptions (030), which is a billing record: it is
-- shaped for PayArc recurring plans and requires monthly_rate_cents + months,
-- so the three prepay tiers cannot be expressed there at all. An election is
-- intent, not money — it exists so a student can commit to a plan while the
-- card rail is dark and Example is collecting by cash or check.
--
-- Not stored in applications.answers: amendApplication() rebuilds that object
-- and preserves only diplomaPath/transcriptPath, so an election living there
-- would be silently erased the first time a student amended their application.
--
-- ADR-002: no DELETE policy, deleted_at + soft_delete RPC branch.

create table lectern.tuition_elections (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references lectern.profiles (id) on delete cascade,
  -- one of lib/pricing.ts TUITION_PLANS ids (monthly OR upfront)
  plan_id text not null,
  -- how the student intends to settle it. 'electronic' is a promise to pay once
  -- the in-app rail opens; it books nothing.
  method text not null check (method in ('cash', 'check', 'electronic')),
  -- denormalized from lib/pricing.ts at election time so an admin reading this
  -- row a year from now sees the figures the student was actually shown, even
  -- if the price sheet has since changed.
  term_years integer not null check (term_years > 0),
  net_total_cents integer not null check (net_total_cents >= 0),
  monthly_rate_cents integer check (monthly_rate_cents >= 0),
  months integer check (months > 0),
  -- free-text from the student ("paying by check at class Monday")
  note text,
  -- selected: the student's live choice. superseded: replaced by a later one;
  -- kept for the audit trail rather than updated in place.
  status text not null default 'selected'
    check (status in ('selected', 'superseded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index tuition_elections_student_idx
  on lectern.tuition_elections (student_id, created_at desc);

-- A student holds ONE live election at a time; changing plans supersedes the
-- old row (done server-side with the service role) before inserting the new one.
create unique index tuition_elections_one_live
  on lectern.tuition_elections (student_id)
  where status = 'selected' and deleted_at is null;

alter table lectern.tuition_elections enable row level security;

-- SELECT: own row, or admin. NOT is_staff() — instructors have no business
-- seeing financial intent (same call as 018 and 030).
create policy tuition_elections_select on lectern.tuition_elections
  for select using (student_id = auth.uid() or lectern.is_admin());

-- INSERT: a student records their own election. Every figure is re-derived
-- server-side from lib/pricing.ts before the insert, so a spoofed amount here
-- never survives; the policy only fixes WHOSE row it is.
create policy tuition_elections_insert on lectern.tuition_elections
  for insert with check (student_id = auth.uid() and status = 'selected');

-- UPDATE: admins only. The selected->superseded transition is done by the
-- server with the SERVICE ROLE, which bypasses RLS.
create policy tuition_elections_update_admin on lectern.tuition_elections
  for update using (lectern.is_admin()) with check (lectern.is_admin());

-- No DELETE policy (ADR-002, financial audit); revoke the migration-001 default.
revoke delete on lectern.tuition_elections from authenticated;

create trigger tuition_elections_updated_at
  before update on lectern.tuition_elections
  for each row execute function lectern.set_updated_at();
