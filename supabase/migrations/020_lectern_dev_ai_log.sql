-- 020_lectern_dev_ai_log.sql
-- Append-only audit trail for the /dev AI ops console (ADR-015). Every prompt run
-- and every tool (mutation) the model chose is recorded here: who, what, when.
-- The AI never touches this table directly — the server writes it around each run.
-- ADR-002 posture: no DELETE policy, delete revoked; console-only cleanup.

create table lectern.dev_ai_log (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references lectern.profiles (id) on delete cascade,
  prompt text not null,
  -- ordered list of {tool, input, result} the model executed this run
  actions jsonb not null default '[]'::jsonb,
  -- the model's final text reply
  reply text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index dev_ai_log_created_idx
  on lectern.dev_ai_log (created_at desc)
  where deleted_at is null;

alter table lectern.dev_ai_log enable row level security;

-- SELECT: admins only.
create policy dev_ai_log_select on lectern.dev_ai_log
  for select using (lectern.is_admin() and deleted_at is null);

-- INSERT: admin files their own run (author pinned to the caller).
create policy dev_ai_log_insert on lectern.dev_ai_log
  for insert with check (author_id = auth.uid() and lectern.is_admin());

-- No UPDATE, no DELETE (ADR-002). Revoke the 001 default DELETE.
revoke delete on lectern.dev_ai_log from authenticated;
