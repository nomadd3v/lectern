-- 019_lectern_feedback.sql
-- In-app feedback from the FAB overlay (ADR-013b). Admins (incl. Mark) send an
-- idea / problem / question from any page; it lands here for review. v1 audience
-- is admins only — widening later is a one-line policy change.
--
-- ADR-002 posture: no in-app hard delete. No DELETE policy, DELETE revoked from
-- `authenticated`; `deleted_at` supports console-only soft delete (no soft_delete
-- RPC branch needed — nothing in-app deletes feedback, mirroring 018/payments).

create table lectern.feedback (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references lectern.profiles (id) on delete cascade,
  kind text not null check (kind in ('idea', 'problem', 'question')),
  message text not null check (char_length(message) between 3 and 4000),
  -- the page the sender was on, when they opted to include it; null otherwise.
  -- Only ever an in-app relative path (server validates before insert).
  page_path text,
  user_agent text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index feedback_created_idx
  on lectern.feedback (created_at desc)
  where deleted_at is null;

alter table lectern.feedback enable row level security;

-- SELECT: admins only (financial-style privacy — feedback may name people/issues).
create policy feedback_select on lectern.feedback
  for select using (lectern.is_admin() and deleted_at is null);

-- INSERT: an admin files their own note. author_id is pinned to the caller so a
-- sender can't attribute feedback to someone else.
create policy feedback_insert on lectern.feedback
  for insert with check (author_id = auth.uid() and lectern.is_admin());

-- No UPDATE policy, no DELETE policy (ADR-002). Revoke the 001 default DELETE.
revoke delete on lectern.feedback from authenticated;
