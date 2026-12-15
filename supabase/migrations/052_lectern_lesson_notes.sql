-- 052_lectern_lesson_notes.sql
-- Private per-student lesson notes (the "My notes" panel under the lesson video).
-- One active note per student per lesson (partial unique index). The notes are the student's
-- own: only the owner can select, insert or update them. Staff, instructors and admins have NO
-- read path (no is_staff / is_admin clause anywhere in these policies).
--
-- Insert/update also require that the lesson is visible to the writer (the lessons SELECT policy
-- runs inside the subquery: published, and enrolled or alumni via can_read_course, 008/011).
--
-- ADR-002 posture: no DELETE policy, DELETE revoked from every API role. Clearing a note saves an
-- empty body; deleted_at exists for console-only cleanup (no soft_delete branch: nothing in the
-- app removes these).
--
-- ADDITIVE ONLY: one new table, touches no existing object.
-- Rollback: supabase/rollback/052_lectern_lesson_notes.down.sql (holds only student notes).

begin;
set local lock_timeout = '5s';

create table lectern.lesson_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default lectern.default_tenant_id()
    constraint lesson_notes_tenant_id_fkey references lectern.tenants(id),
  student_id uuid not null default auth.uid()
    constraint lesson_notes_student_id_fkey references lectern.profiles(id),
  lesson_id uuid not null
    constraint lesson_notes_lesson_id_fkey references lectern.lessons(id),
  body_md text not null default '' check (char_length(body_md) <= 50000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index lesson_notes_one_active_idx
  on lectern.lesson_notes (student_id, lesson_id)
  where deleted_at is null;

create index lesson_notes_lesson_idx on lectern.lesson_notes (lesson_id);

create trigger lesson_notes_set_updated_at
  before update on lectern.lesson_notes
  for each row execute function lectern.set_updated_at();

alter table lectern.lesson_notes enable row level security;

create policy lesson_notes_select on lectern.lesson_notes
  for select using (student_id = auth.uid() and deleted_at is null);

create policy lesson_notes_insert on lectern.lesson_notes
  for insert with check (
    student_id = auth.uid()
    and exists (select 1 from lectern.lessons l where l.id = lesson_id)
  );

create policy lesson_notes_update on lectern.lesson_notes
  for update
  using (student_id = auth.uid() and deleted_at is null)
  with check (
    student_id = auth.uid()
    and exists (select 1 from lectern.lessons l where l.id = lesson_id)
  );

-- Tenant isolation, identical to the policy 039 puts on every table.
create policy tenant_isolation on lectern.lesson_notes
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));

-- 001's default privileges would otherwise hand out everything.
revoke all on lectern.lesson_notes from anon;
revoke delete on lectern.lesson_notes from authenticated;

notify pgrst, 'reload schema';

commit;
