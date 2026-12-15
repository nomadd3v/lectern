-- 058_lectern_fillable_worksheets.sql
-- Interactive (fillable) worksheets. Three additive pieces:
--
--   1. assignments.worksheet_form jsonb   STUDENT-SAFE form spec (no answers, shuffles already applied).
--      Students can SELECT assignments, so nothing answer-bearing may live here.
--   2. assignment_answer_keys.key_json jsonb   the machine-readable key. Same staff-only RLS as 057;
--      there is no student read path. Only submit_worksheet (security definer) reads it for grading.
--   3. lectern.worksheet_responses   one draft per student per worksheet (autosave target).
--
-- worksheet_responses posture (decided here, mirrored in docs/business-rules/lms-rules.md):
--   * OWNER can read and write their own draft, until their submission is graded (then it locks).
--   * Course instructors/admins can READ responses ALWAYS (drafts included, not only after submit).
--     Chosen over "only once submitted" because it lets an instructor see who has started, and it
--     matches how the answer rows are consumed (the grading page shows each student's responses
--     next to the key). Students are told their draft is visible to instructors.
--   * Staff have NO write path. Nobody has a DELETE path (ADR-002).
--   * The client may write ONLY `answers`: result and submitted_at are not writable by any API role
--     (column-level grants), so a student cannot forge an auto-check score. submit_worksheet writes them.
--
-- submit_worksheet(p_assignment_id, p_body_text): the only way a worksheet becomes a submission. It
-- grades the objective items (blank, match, order, true/false, choice) against key_json, upserts the
-- submissions row (never touching score, which would lock grading), and returns per-item right/wrong
-- counts. It never returns the correct answers; a student may resubmit until graded.
--
-- restart_worksheet(p_assignment_id) starts a fresh attempt (retry) with a new shuffle.
--
-- ADDITIVE ONLY. Rollback: supabase/rollback/058_lectern_fillable_worksheets.down.sql
-- (holds student drafts: take a backup first).

begin;
set local lock_timeout = '5s';

alter table lectern.assignments add column worksheet_form jsonb;
alter table lectern.assignment_answer_keys add column key_json jsonb;

create table lectern.worksheet_responses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default lectern.default_tenant_id()
    constraint worksheet_responses_tenant_id_fkey references lectern.tenants(id),
  assignment_id uuid not null,
  student_id uuid not null default auth.uid()
    constraint worksheet_responses_student_id_fkey references lectern.profiles(id),
  answers jsonb not null default '{}'::jsonb
    check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 200000),
  result jsonb,
  submitted_at timestamptz,
  -- Retry counter. The on-screen order of matching/sequencing/choices/T-F/word-bank is shuffled
  -- from (student, assignment, attempt), so every retry looks different. Answers are stored by
  -- STABLE item/option index (position in worksheet_form), never by screen position, so grading
  -- and the staff key are independent of the shuffle. Only restart_worksheet() bumps it.
  attempt int not null default 1 check (attempt between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint worksheet_responses_assignment_fkey
    foreign key (assignment_id, tenant_id)
    references lectern.assignments (id, tenant_id),
  constraint worksheet_responses_one_per_student unique (assignment_id, student_id)
);

create index worksheet_responses_student_idx on lectern.worksheet_responses (student_id);

create trigger worksheet_responses_set_updated_at
  before update on lectern.worksheet_responses
  for each row execute function lectern.set_updated_at();

alter table lectern.worksheet_responses enable row level security;

create policy worksheet_responses_select on lectern.worksheet_responses
  for select using (
    student_id = auth.uid()
    or exists (
      select 1 from lectern.assignments a
      where a.id = assignment_id and lectern.is_course_instructor(a.course_id)
    )
  );

create policy worksheet_responses_insert on lectern.worksheet_responses
  for insert with check (
    student_id = auth.uid()
    and exists (
      select 1 from lectern.assignments a
      where a.id = assignment_id
        and a.worksheet_form is not null
        and (lectern.is_enrolled(a.course_id) or lectern.is_course_instructor(a.course_id))
    )
    and not exists (
      select 1 from lectern.submissions s
      where s.assignment_id = worksheet_responses.assignment_id
        and s.student_id = auth.uid() and s.score is not null
    )
  );

create policy worksheet_responses_update on lectern.worksheet_responses
  for update
  using (
    student_id = auth.uid()
    and not exists (
      select 1 from lectern.submissions s
      where s.assignment_id = worksheet_responses.assignment_id
        and s.student_id = auth.uid() and s.score is not null
    )
  )
  with check (student_id = auth.uid());

-- Tenant isolation, identical to the policy 039 puts on every table.
create policy tenant_isolation on lectern.worksheet_responses
  as restrictive for all
  using (tenant_id = (select lectern.request_tenant_id()))
  with check (tenant_id = (select lectern.request_tenant_id()));

-- API roles may write ONLY the answers (and name the assignment on insert).
revoke all on lectern.worksheet_responses from anon;
revoke insert, update, delete on lectern.worksheet_responses from authenticated;
grant insert (assignment_id, answers) on lectern.worksheet_responses to authenticated;
grant update (answers) on lectern.worksheet_responses to authenticated;

create or replace function lectern.submit_worksheet(p_assignment_id uuid, p_body_text text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_student uuid := auth.uid();
  v_tenant uuid := lectern.current_tenant_id();
  v_course uuid;
  v_form jsonb;
  v_key jsonb;
  v_answers jsonb;
  v_idx text;
  v_entry jsonb;
  v_kind text;
  v_flags jsonb;
  v_items jsonb := '{}'::jsonb;
  v_want jsonb;
  v_got jsonb;
  v_ord bigint;
  v_ok boolean;
  v_correct int := 0;
  v_total int := 0;
  v_result jsonb;
  v_body text;
begin
  if v_student is null then
    raise exception 'not authenticated';
  end if;
  if v_tenant is null then
    raise exception 'worksheet not found';
  end if;

  select a.course_id, a.worksheet_form into v_course, v_form
  from lectern.assignments a
  where a.id = p_assignment_id and a.deleted_at is null and a.tenant_id = v_tenant;
  if v_course is null or v_form is null then
    raise exception 'worksheet not found';
  end if;
  if not exists (
    select 1 from lectern.courses c
    where c.id = v_course and c.deleted_at is null and c.tenant_id = v_tenant
  ) then
    raise exception 'worksheet not found';
  end if;
  if not (lectern.is_enrolled(v_course) or lectern.is_course_instructor(v_course)) then
    raise exception 'not enrolled in this course';
  end if;
  if exists (
    select 1 from lectern.submissions s
    where s.assignment_id = p_assignment_id and s.student_id = v_student
      and s.tenant_id = v_tenant and (s.score is not null or s.graded_by is not null)
  ) then
    raise exception 'already graded';
  end if;

  select r.answers into v_answers
  from lectern.worksheet_responses r
  where r.assignment_id = p_assignment_id and r.student_id = v_student and r.tenant_id = v_tenant;
  if v_answers is null then
    raise exception 'nothing to submit yet';
  end if;

  select k.key_json into v_key
  from lectern.assignment_answer_keys k
  where k.assignment_id = p_assignment_id and k.tenant_id = v_tenant;

  if v_key is not null then
    for v_idx, v_entry in select key, value from jsonb_each(v_key) loop
      v_kind := v_entry ->> 'kind';
      continue when v_kind is null or v_kind = 'open';
      v_flags := '[]'::jsonb;
      for v_want, v_ord in
        select value, ordinality from jsonb_array_elements(v_entry -> 'answers') with ordinality
      loop
        v_got := (v_answers -> v_idx) -> (v_ord - 1)::int;
        if v_kind = 'tf' then
          v_got := v_got -> 'v';
        end if;
        v_ok := v_got is not null and jsonb_typeof(v_got) <> 'null'
          and lower(regexp_replace(btrim(v_got #>> '{}'), '\s+', ' ', 'g'))
            = lower(regexp_replace(btrim(v_want #>> '{}'), '\s+', ' ', 'g'));
        v_flags := v_flags || to_jsonb(v_ok);
        v_total := v_total + 1;
        if v_ok then v_correct := v_correct + 1; end if;
      end loop;
      v_items := v_items || jsonb_build_object(v_idx, v_flags);
    end loop;
  end if;

  v_result := jsonb_build_object('correct', v_correct, 'total', v_total, 'items', v_items);

  v_body := left(coalesce(p_body_text, ''), 100000);
  if v_total > 0 then
    v_body := v_body || E'\n\nAuto-checked: ' || v_correct || ' of ' || v_total || ' objective items correct.';
  end if;

  insert into lectern.submissions (assignment_id, student_id, body_text, submitted_at, tenant_id)
  values (p_assignment_id, v_student, v_body, now(), v_tenant)
  on conflict (assignment_id, student_id) do update
    set body_text = excluded.body_text, submitted_at = excluded.submitted_at
    where lectern.submissions.score is null and lectern.submissions.graded_by is null;

  update lectern.worksheet_responses
    set result = v_result, submitted_at = now()
  where assignment_id = p_assignment_id and student_id = v_student and tenant_id = v_tenant;

  return v_result;
end;
$$;

revoke execute on function lectern.submit_worksheet(uuid, text) from public, anon;
grant execute on function lectern.submit_worksheet(uuid, text) to authenticated, service_role;

-- "Try again": clears the draft and starts attempt N+1 (a fresh answer order). Allowed until graded.
-- The existing submission row stays as-is until the student submits the new attempt.
create or replace function lectern.restart_worksheet(p_assignment_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_student uuid := auth.uid();
  v_tenant uuid := lectern.current_tenant_id();
  v_course uuid;
  v_attempt int;
begin
  if v_student is null or v_tenant is null then
    raise exception 'not authenticated';
  end if;
  select a.course_id into v_course
  from lectern.assignments a
  where a.id = p_assignment_id and a.deleted_at is null and a.tenant_id = v_tenant
    and a.worksheet_form is not null;
  if v_course is null then
    raise exception 'worksheet not found';
  end if;
  if not (lectern.is_enrolled(v_course) or lectern.is_course_instructor(v_course)) then
    raise exception 'not enrolled in this course';
  end if;
  if exists (
    select 1 from lectern.submissions s
    where s.assignment_id = p_assignment_id and s.student_id = v_student
      and s.tenant_id = v_tenant and (s.score is not null or s.graded_by is not null)
  ) then
    raise exception 'already graded';
  end if;
  update lectern.worksheet_responses
    set answers = '{}'::jsonb, result = null, submitted_at = null, attempt = attempt + 1
  where assignment_id = p_assignment_id and student_id = v_student and tenant_id = v_tenant
  returning attempt into v_attempt;
  if v_attempt is null then
    raise exception 'nothing to restart';
  end if;
  return v_attempt;
end;
$$;

revoke execute on function lectern.restart_worksheet(uuid) from public, anon;
grant execute on function lectern.restart_worksheet(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
