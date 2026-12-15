-- 057_lectern_curriculum_presets.sql
-- Curriculum presets (a design note (not included)). The preset definitions live in
-- code (lib/curriculum/presets); the database stores only the chosen KEY, validated by a check
-- constraint, on the course (override) and on the tenant (default).
--
-- Also adds lectern.assignment_answer_keys: the instructor answer key for generated worksheets.
-- It is a separate table, not a column on assignments, for the same reason quiz_answers is: students
-- can SELECT assignments, and a column cannot be hidden from a role that may read the row.
-- STAFF ONLY: no student SELECT path exists. No DELETE policy or grant (ADR-002).
--
-- Adding a preset later = widen both check constraints in a new migration.
-- ADDITIVE ONLY: two nullable columns and one new table.
-- Rollback: supabase/rollback/057_lectern_curriculum_presets.down.sql

begin;
set local lock_timeout = '5s';

alter table lectern.courses
  add column curriculum_preset text
    constraint courses_curriculum_preset_check
    check (curriculum_preset in ('seminary','bible-college','young-adults','youth','kids-older','kids-younger','small-group'));

alter table lectern.tenants
  add column default_curriculum_preset text
    constraint tenants_default_curriculum_preset_check
    check (default_curriculum_preset in ('seminary','bible-college','young-adults','youth','kids-older','kids-younger','small-group'));

update lectern.tenants set default_curriculum_preset = 'seminary' where slug = 'main';

create table lectern.assignment_answer_keys (
  assignment_id uuid primary key,
  tenant_id uuid not null default lectern.default_tenant_id()
    constraint assignment_answer_keys_tenant_id_fkey references lectern.tenants(id),
  answer_key_md text not null check (char_length(answer_key_md) <= 40000),
  preset_key text,
  created_at timestamptz not null default now(),
  constraint assignment_answer_keys_assignment_fkey
    foreign key (assignment_id, tenant_id)
    references lectern.assignments (id, tenant_id)
);

alter table lectern.assignment_answer_keys enable row level security;

create policy assignment_answer_keys_select_staff on lectern.assignment_answer_keys
  for select using (exists (
    select 1 from lectern.assignments a
    where a.id = assignment_id and lectern.is_course_instructor(a.course_id)
  ));
create policy assignment_answer_keys_insert_staff on lectern.assignment_answer_keys
  for insert with check (exists (
    select 1 from lectern.assignments a
    where a.id = assignment_id and lectern.is_course_instructor(a.course_id)
  ));
create policy assignment_answer_keys_update_staff on lectern.assignment_answer_keys
  for update
  using (exists (
    select 1 from lectern.assignments a
    where a.id = assignment_id and lectern.is_course_instructor(a.course_id)
  ))
  with check (exists (
    select 1 from lectern.assignments a
    where a.id = assignment_id and lectern.is_course_instructor(a.course_id)
  ));

-- Tenant isolation, identical to the policy 039 puts on every table.
create policy tenant_isolation on lectern.assignment_answer_keys
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));

revoke all on lectern.assignment_answer_keys from anon;
revoke delete on lectern.assignment_answer_keys from authenticated;

notify pgrst, 'reload schema';

commit;
