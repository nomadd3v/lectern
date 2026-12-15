-- Student tuition classification — who gets the discount, decided by the office.
--
-- the client's rule (relayed by product decision 2026-09-14):
--   • Example MEMBER     — $25/mo off, but ONLY when auditing.
--   • Example LEADERSHIP — $25/mo off, auditing OR taking the course for credit.
--   • Plain AUDIT (non-member) — markable, but full price.
--   • The discount applies to BOTH monthly and prepay, so $25/mo = $300/year.
--     Prepay nets become 1yr $1,140→$840, 2yr $2,220→$1,620, 3yr $3,240→$2,340
--     (the $25/mo comes off ON TOP of the existing 5 / 7.5 / 10% prepay cuts).
--
-- This REPLACES the derived eligibility in lib/applications-fields.ts
-- (auditMemberEligible), which read the student's accepted application answers.
-- That could only ever express "Audit only + Member" and had no room for
-- leadership, so the discount is now an OFFICE-ASSIGNED fact stored here.
-- Still server-side-only: the browser posts a plan id, never a price or a tier.
--
-- Confidentiality (the client: "that is not for anyone else to see") is why SELECT is
-- own-row-or-ADMIN, not is_staff() — instructors never see classifications, the
-- same call 018, 030 and 032 made for financial rows.
--
-- ADR-002: no DELETE policy, deleted_at + soft-delete posture.

create table lectern.student_billing (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique
    references lectern.profiles (id) on delete cascade,
  classification text not null default 'standard'
    check (classification in ('standard', 'audit', 'audit_member', 'leadership')),
  -- Per-student price adjustment for the cases the four classifications can't
  -- express. Overrides the
  -- monthly rate outright; null = use the classification's derived rate.
  monthly_rate_override_cents integer check (monthly_rate_override_cents >= 0),
  -- A PayArc PLAN IS ITS AMOUNT — there is no per-subscription price field. So
  -- an override is only billable on the card rail once an admin has created a
  -- matching plan in the PayArc dashboard and pasted its id here. With an
  -- override set and this null, the app refuses to start a card subscription
  -- rather than silently billing the standard rate (cash/check still work).
  payarc_plan_id text,
  -- why this student is classified the way they are ("elder, Example Seminary")
  note text,
  set_by uuid references lectern.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

comment on table lectern.student_billing is
  'Office-assigned tuition classification + optional per-student price override. Admin-writable, student-readable for their own row only.';

-- SELECT: own row, or admin. NOT is_staff().
create policy student_billing_select on lectern.student_billing
  for select using (student_id = auth.uid() or lectern.is_admin());

create policy student_billing_insert_admin on lectern.student_billing
  for insert with check (lectern.is_admin());

create policy student_billing_update_admin on lectern.student_billing
  for update using (lectern.is_admin()) with check (lectern.is_admin());

alter table lectern.student_billing enable row level security;

-- No DELETE policy (ADR-002); revoke the migration-001 default grant.
revoke delete on lectern.student_billing from authenticated;

create trigger student_billing_updated_at
  before update on lectern.student_billing
  for each row execute function lectern.set_updated_at();
