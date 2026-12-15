-- ════════════════════════════════════════════════════════════════════════════
-- lectern tenancy isolation test (modelled on host-platform 0002_rls_tests.sql).
--
-- Runs against a THROWAWAY local Postgres that has had supabase-stubs.sql and
-- migrations 001..039 applied. NEVER point this at a hosted project: it creates
-- auth users and rolls back at the end, but it is written for scratch databases.
--
--   scripts/checks/tenancy-isolation.sh          (replays migrations, runs this)
--
-- Two tenants (main = A, beta = B), admin/instructor/student in each, one row in
-- EVERY table per tenant. Impersonation is by SET LOCAL ROLE + request.jwt.claims +
-- request.headers (the GUCs PostgREST sets). Any failed assertion raises and aborts
-- (psql ON_ERROR_STOP); success prints "TENANCY ISOLATION: ALL PASSED (n assertions)".
-- ════════════════════════════════════════════════════════════════════════════
\set ON_ERROR_STOP on
begin;

create schema tt;
grant usage on schema tt to public;

create function tt.ok(label text) returns void language plpgsql as $$
begin
  perform set_config('tt.pass', (coalesce(nullif(current_setting('tt.pass', true), ''), '0')::int + 1)::text, true);
end $$;

create function tt.check(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then
    raise exception 'ISOLATION FAIL: %', label;
  end if;
  perform tt.ok(label);
end $$;

create function tt.as_root() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.headers', '', true);
end $$;

create function tt.as_user(uid uuid, slug text default null) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', case when slug is null then '' else json_build_object('x-tenant-slug', slug)::text end, true);
  set local role authenticated;
end $$;

create function tt.as_anon(slug text default null) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  perform set_config('request.headers', case when slug is null then '' else json_build_object('x-tenant-slug', slug)::text end, true);
  set local role anon;
end $$;

-- scalar count under the current role; permission errors count as 0 visible rows
create function tt.n(q text) returns bigint language plpgsql as $$
declare r bigint;
begin
  execute q into r;
  return r;
exception when insufficient_privilege then
  return 0;
end $$;

-- run a statement that must NOT succeed (error) or must affect 0 rows
create function tt.denied(q text, label text) returns void language plpgsql as $$
declare r bigint;
begin
  begin
    execute q;
    get diagnostics r = row_count;
  exception when others then
    perform tt.ok(label || ' [error: ' || sqlstate || ']');
    return;
  end;
  if r > 0 then raise exception 'ISOLATION FAIL (statement succeeded, % rows): %', r, label; end if;
  perform tt.ok(label || ' [0 rows]');
end $$;

-- ── fixtures ────────────────────────────────────────────────────────────────
-- A = the seeded main tenant, B = a second tenant.
insert into lectern.tenants (id, slug, name, hosts, features, processor)
values ('b0b0b0b0-0000-4000-8000-000000000002', 'beta', 'Beta Workshops', array['beta.test'], '{"sessions":true}', 'stripe');

create function tt.u(tag text) returns uuid language sql immutable as $$ select md5('tt:' || tag)::uuid $$;

-- users (profiles are created by the real handle_new_user trigger, from metadata)
do $$
declare x text; t text;
begin
  foreach t in array array['a','b'] loop
    foreach x in array array['admin','instructor','student'] loop
      insert into auth.users (id, email, raw_user_meta_data)
      values (tt.u(t||x), t||x||'@t.test',
        jsonb_build_object('app_source','lectern','full_name',t||x,
                           'tenant_slug', case t when 'a' then 'main' else 'beta' end));
    end loop;
  end loop;
  update lectern.profiles set status='approved', role='admin'      where id in (tt.u('aadmin'), tt.u('badmin'));
  update lectern.profiles set status='approved', role='instructor' where id in (tt.u('ainstructor'), tt.u('binstructor'));
  update lectern.profiles set status='approved', role='student'    where id in (tt.u('astudent'), tt.u('bstudent'));
end $$;

-- one row in EVERY lectern table for a tenant (explicit tenant_id: root has no JWT)
create function tt.seed(tn uuid, p text) returns void language plpgsql as $$
declare
  adm uuid := tt.u(p||'admin'); ins uuid := tt.u(p||'instructor'); stu uuid := tt.u(p||'student');
  co uuid := tt.u(p||'course'); le uuid := tt.u(p||'lesson'); asg uuid := tt.u(p||'asg');
  qz uuid := tt.u(p||'quiz'); qq uuid := tt.u(p||'qq'); o1 uuid := tt.u(p||'o1'); o2 uuid := tt.u(p||'o2');
  th uuid := tt.u(p||'thread'); gc uuid := tt.u(p||'gc'); mi uuid := tt.u(p||'mi');
begin
  insert into lectern.cohorts (id, name, tenant_id) values (tt.u(p||'cohort'), p||' cohort', tn);
  insert into lectern.courses (id, title, status, instructor_id, cohort_id, tenant_id)
    values (co, p||' course', 'published', ins, tt.u(p||'cohort'), tn);
  insert into lectern.enrollments (course_id, student_id, tenant_id) values (co, stu, tn);
  insert into lectern.lessons (id, course_id, title, tenant_id) values (le, co, p||' lesson', tn);
  insert into lectern.lesson_attachments (lesson_id, kind, title, url, tenant_id)
    values (le, 'link', p||' att', 'https://x.test', tn);
  insert into lectern.lesson_completions (lesson_id, student_id, tenant_id) values (le, stu, tn);
  insert into lectern.grade_categories (id, course_id, name, tenant_id) values (gc, co, p||' cat', tn);
  insert into lectern.assignments (id, course_id, title, tenant_id) values (asg, co, p||' asg', tn);
  insert into lectern.submissions (assignment_id, student_id, tenant_id) values (asg, stu, tn);
  insert into lectern.manual_grade_items (id, course_id, title, tenant_id) values (mi, co, p||' item', tn);
  insert into lectern.manual_grades (item_id, student_id, tenant_id) values (mi, stu, tn);
  insert into lectern.quizzes (id, course_id, title, published_at, attempt_limit, tenant_id) values (qz, co, p||' quiz', now(), 3, tn);
  insert into lectern.quiz_questions (id, quiz_id, prompt, tenant_id) values (qq, qz, 'q?', tn);
  insert into lectern.quiz_options (id, question_id, label, tenant_id) values (o1, qq, 'yes', tn), (o2, qq, 'no', tn);
  insert into lectern.quiz_answers (question_id, correct_option_id, tenant_id) values (qq, o1, tn);
  insert into lectern.quiz_attempts (quiz_id, student_id, attempt_number, answers, score, total, tenant_id)
    values (qz, stu, 1, '{}', 0, 1, tn);
  insert into lectern.discussion_threads (id, course_id, author_id, title, body_md, tenant_id)
    values (th, co, stu, 't', 'b', tn);
  insert into lectern.discussion_replies (thread_id, author_id, body_md, tenant_id) values (th, stu, 'r', tn);
  insert into lectern.announcements (course_id, author_id, title, tenant_id) values (co, ins, p||' ann', tn);
  insert into lectern.applications (id, user_id, status, tenant_id) values (tt.u(p||'app'), stu, 'submitted', tn);
  insert into lectern.registration_payments (student_id, course_id, kind, amount_cents, tenant_id)
    values (stu, co, 'course', 100, tn);
  insert into lectern.student_billing (student_id, tenant_id) values (stu, tn);
  insert into lectern.tuition_elections (student_id, plan_id, method, term_years, net_total_cents, tenant_id)
    values (stu, 'p', 'cash', 1, 100, tn);
  insert into lectern.tuition_subscriptions (student_id, plan_id, monthly_rate_cents, months, tenant_id)
    values (stu, 'p', 10, 1, tn);
  insert into lectern.course_excerpts (course_id, text, tenant_id) values (co, 'x', tn);
  insert into lectern.course_resources (course_id, kind, title, url, tenant_id) values (co, 'link', p||' res', 'https://x.test', tn);
  insert into lectern.seminary_resources (kind, title, url, tenant_id) values ('link', p||' sres', 'https://x.test', tn);
  insert into lectern.managed_pages (slug, tenant_id) values ('home', tn);
  insert into lectern.managed_page_versions (slug, content, tenant_id) values ('home', '{}', tn);
  insert into lectern.link_hits (slug, tenant_id) values (p||'-hit', tn);
  insert into lectern.info_requests (tenant_id, full_name, email) values (tn, p||' lead', p||'-lead@x.test');
  -- 045 drip tables (service-role only; seeded so the structural checks cover them)
  insert into lectern.email_suppressions (tenant_id, email) values (tn, p||'-stop@x.test');
  insert into lectern.drip_sends (tenant_id, lead_kind, lead_id, step) values (tn, 'info_request', tt.u(p||'driplead'), 1);
  -- 049 announcement send log (service-role only)
  insert into lectern.announcement_sends (tenant_id, announcement, email) values (tn, 'restructure-2026-12', p||'-ann@x.test');
  -- 051 pipeline contact log (admin-only, append-only)
  insert into lectern.pipeline_events (tenant_id, email, kind, created_by) values (tn, p||'-lead@x.test', 'contacted', adm);
  -- 056 AI usage log (staff insert own; append-only)
  insert into lectern.ai_usage_log (tenant_id, user_id, task, calls) values (tn, ins, 'seed', 2);
  -- 052 private lesson notes (owner-only)
  insert into lectern.lesson_notes (tenant_id, student_id, lesson_id, body_md) values (tn, stu, le, p||' note');
  insert into lectern.feedback (author_id, kind, message, tenant_id) values (adm, 'idea', p||' feedback', tn);
  insert into lectern.dev_ai_log (author_id, prompt, tenant_id) values (adm, p||' prompt', tn);
  -- 058 fillable worksheets: student-safe form on the assignment, machine key, one draft per student
  update lectern.assignments set worksheet_form = '{"v":1,"intro":"","leaderRead":false,"activities":[]}' where id = asg;
  insert into lectern.assignment_answer_keys (assignment_id, tenant_id, answer_key_md, key_json)
    values (asg, tn, 'key', '{"0":{"kind":"blank","answers":["x"]},"1":{"kind":"tf","answers":[true,false]}}');
  insert into lectern.worksheet_responses (tenant_id, assignment_id, student_id, answers)
    values (tn, asg, stu, '{"0":["X "],"1":[{"v":true},{"v":true}]}');
end $$;

select tt.seed('a1d1c0de-0000-4000-8000-000000000001', 'a');
select tt.seed('b0b0b0b0-0000-4000-8000-000000000002', 'b');
-- per-tenant keys: same slug in two tenants is legal (PK is (tenant_id, slug))
insert into lectern.seminary_pages (slug, tenant_id)
  select slug, 'b0b0b0b0-0000-4000-8000-000000000002' from lectern.seminary_pages
  where tenant_id = 'a1d1c0de-0000-4000-8000-000000000001' limit 1;
insert into lectern.grade_scale_bands (min_pct, letter, tenant_id) values (0, 'F', 'b0b0b0b0-0000-4000-8000-000000000002'),
  (60, 'D', 'b0b0b0b0-0000-4000-8000-000000000002');

-- snapshot per-table, per-tenant row counts for tamper detection
create table tt.snap as
select c.relname as rel,
       tt.n(format('select count(*) from lectern.%I where tenant_id = %L', c.relname, 'a1d1c0de-0000-4000-8000-000000000001')) as cnt_a,
       tt.n(format('select count(*) from lectern.%I where tenant_id = %L', c.relname, 'b0b0b0b0-0000-4000-8000-000000000002')) as cnt_b
-- rate_limits (042) is tenant-agnostic infrastructure: no tenant_id, no policies, not granted to app roles.
from pg_class c where c.relnamespace = 'lectern'::regnamespace and c.relkind = 'r' and c.relname not in ('tenants', 'rate_limits');
grant select on tt.snap to public;

-- ── 0. structure ────────────────────────────────────────────────────────────
do $$
declare r record; n int := 0;
begin
  for r in select rel, cnt_a, cnt_b from tt.snap loop
    n := n + 1;
    perform tt.check(r.cnt_a >= 1 and r.cnt_b >= 1, 'seed covers table '||r.rel);
    perform tt.check(exists (
      select 1 from pg_policies p where p.schemaname='lectern' and p.tablename=r.rel
        and p.policyname='tenant_isolation' and p.permissive='RESTRICTIVE' and p.cmd='ALL'
        and p.qual like '%request_tenant_id%' and p.with_check like '%request_tenant_id%'),
      'restrictive tenant_isolation policy on '||r.rel);
    perform tt.check(exists (
      select 1 from pg_attribute a where a.attrelid=('lectern.'||r.rel)::regclass
        and a.attname='tenant_id' and a.attnotnull), 'tenant_id NOT NULL on '||r.rel);
    perform tt.check((select relrowsecurity from pg_class where oid=('lectern.'||r.rel)::regclass), 'RLS enabled on '||r.rel);
    -- ADR-002: no app DELETE grant (lesson_completions un-mark is the one long-standing exception)
    perform tt.check(r.rel = 'lesson_completions' or not has_table_privilege('authenticated', 'lectern.'||r.rel, 'DELETE'),
      'no authenticated DELETE grant on '||r.rel);
    perform tt.check(not has_table_privilege('anon', 'lectern.'||r.rel, 'DELETE'), 'no anon DELETE on '||r.rel);
  end loop;
  perform tt.check(n >= 34, 'covered all tables ('||n||')');
  -- composite FKs on the parents that matter
  perform tt.check((select count(*) from pg_constraint where contype='f' and pg_get_constraintdef(oid) like '%, tenant_id) REFERENCES%'
                    and connamespace='lectern'::regnamespace and conrelid::regclass::text in ('lectern.lessons','lectern.assignments','lectern.quizzes',
                        'lectern.enrollments','lectern.discussion_threads','lectern.course_resources',
                        'lectern.submissions','lectern.quiz_attempts','lectern.registration_payments')) >= 12,
                   'composite tenant FKs present on core children');
  -- exactly ONE FK per (child, referenced table, column): parallel FKs would make PostgREST embeds ambiguous
  perform tt.check(not exists (
    select 1 from pg_constraint c where c.contype='f' and c.connamespace='lectern'::regnamespace
    group by c.conrelid, c.confrelid, c.conkey[1] having count(*) > 1), 'no duplicate FKs (PostgREST embeds stay unambiguous)');
end $$;

-- ── 1. composite FKs: a child cannot point at another tenant's parent ──────
do $$
declare A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001'; B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002';
begin
  perform tt.denied(format('insert into lectern.lessons (course_id, title, tenant_id) values (%L,%L,%L)', tt.u('acourse'),'x',B), 'lesson(B) -> course(A)');
  perform tt.denied(format('insert into lectern.assignments (course_id, title, tenant_id) values (%L,%L,%L)', tt.u('acourse'),'x',B), 'assignment(B) -> course(A)');
  perform tt.denied(format('insert into lectern.quizzes (course_id, title, tenant_id) values (%L,%L,%L)', tt.u('acourse'),'x',B), 'quiz(B) -> course(A)');
  perform tt.denied(format('insert into lectern.enrollments (course_id, student_id, tenant_id) values (%L,%L,%L)', tt.u('acourse'),tt.u('bstudent'),B), 'enrollment(B) -> course(A)');
  perform tt.denied(format('insert into lectern.enrollments (course_id, student_id, tenant_id) values (%L,%L,%L)', tt.u('acourse'),tt.u('bstudent'),A), 'enrollment(A) of B student');
  perform tt.denied(format('insert into lectern.discussion_threads (course_id, author_id, title, body_md, tenant_id) values (%L,%L,%L,%L,%L)', tt.u('acourse'),tt.u('astudent'),'t','b',B), 'thread(B) -> course(A)');
  perform tt.denied(format('insert into lectern.course_resources (course_id, kind, title, url, tenant_id) values (%L,%L,%L,%L,%L)', tt.u('acourse'),'link','x','https://x.test',B), 'resource(B) -> course(A)');
  perform tt.denied(format('insert into lectern.submissions (assignment_id, student_id, tenant_id) values (%L,%L,%L)', tt.u('aasg'),tt.u('bstudent'),A), 'submission(A) by B student');
  perform tt.denied(format('insert into lectern.submissions (assignment_id, student_id, tenant_id) values (%L,%L,%L)', tt.u('basg'),tt.u('astudent'),A), 'submission(A) -> assignment(B)');
  perform tt.denied(format('insert into lectern.quiz_attempts (quiz_id, student_id, attempt_number, answers, score, total, tenant_id) values (%L,%L,2,%L,0,1,%L)', tt.u('aquiz'),tt.u('bstudent'),'{}',A), 'attempt(A) by B student');
  perform tt.denied(format('insert into lectern.quiz_attempts (quiz_id, student_id, attempt_number, answers, score, total, tenant_id) values (%L,%L,2,%L,0,1,%L)', tt.u('bquiz'),tt.u('astudent'),'{}',A), 'attempt(A) -> quiz(B)');
  perform tt.denied(format('insert into lectern.registration_payments (student_id, course_id, kind, amount_cents, tenant_id) values (%L,%L,%L,1,%L)', tt.u('astudent'),tt.u('bcourse'),'course',A), 'payment(A) -> course(B)');
  perform tt.denied(format('insert into lectern.registration_payments (student_id, course_id, kind, amount_cents, tenant_id) values (%L,%L,%L,1,%L)', tt.u('bstudent'),tt.u('acourse'),'course',A), 'payment(A) of B student');
  perform tt.denied(format('insert into lectern.courses (title, instructor_id, tenant_id) values (%L,%L,%L)', 'x', tt.u('binstructor'), A), 'course(A) taught by B instructor');
  perform tt.denied(format('insert into lectern.courses (title, instructor_id, cohort_id, tenant_id) values (%L,%L,%L,%L)', 'x', tt.u('ainstructor'), tt.u('bcohort'), A), 'course(A) in B cohort');
  perform tt.denied(format('insert into lectern.managed_page_versions (slug, content, tenant_id) values (%L,%L,%L)', 'nopage', '{}', A), 'page version -> missing page');
  -- same slug in two tenants is legal (checked by seed); duplicate in the SAME tenant is not
  perform tt.denied(format('insert into lectern.managed_pages (slug, tenant_id) values (%L,%L)', 'home', A), 'duplicate page slug in one tenant');
  -- re-pointing an existing row is blocked too
  perform tt.denied(format('update lectern.lessons set course_id = %L where id = %L', tt.u('bcourse'), tt.u('alesson')), 'lesson(A) re-pointed to course(B)');
  -- tenants: host can't be shared
  perform tt.denied($q$insert into lectern.tenants (slug, name, hosts) values ('dup','Dup', array['LOCALHOST'])$q$, 'tenant host collision');
end $$;

-- ── 2. generic read/write isolation, every table, every role of both tenants ─
do $$
declare
  A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001'; B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002';
  u record; r record; other uuid; mine uuid; seen bigint; moved bigint;
begin
  for u in select * from (values
      ('aadmin','main',A,B),('ainstructor','main',A,B),('astudent','main',A,B),
      ('badmin','beta',B,A),('binstructor','beta',B,A),('bstudent','beta',B,A)) v(who, slug, mine, other)
  loop
    for r in select rel from tt.snap order by rel loop
      -- header must not matter for a user with a profile: aim it at the OTHER tenant
      perform tt.as_user(tt.u(u.who), case u.slug when 'main' then 'beta' else 'main' end);
      seen := tt.n(format('select count(*) from lectern.%I where tenant_id = %L', r.rel, u.other));
      perform tt.check(seen = 0, format('%s reads 0 rows of %s in other tenant', u.who, r.rel));
      seen := tt.n(format('select count(*) from lectern.%I where tenant_id <> %L', r.rel, u.mine));
      perform tt.check(seen = 0, format('%s sees only own tenant in %s', u.who, r.rel));
      -- cross-tenant UPDATE (touch) must hit 0 rows
      perform tt.denied(format('update lectern.%I set tenant_id = tenant_id where tenant_id = %L', r.rel, u.other),
                        format('%s cannot update other-tenant %s', u.who, r.rel));
      -- moving own rows into the other tenant must fail
      perform tt.denied(format('update lectern.%I set tenant_id = %L where tenant_id = %L', r.rel, u.other, u.mine),
                        format('%s cannot move %s rows to other tenant', u.who, r.rel));
      -- cross-tenant DELETE (only lesson_completions is even grantable)
      perform tt.denied(format('delete from lectern.%I where tenant_id = %L', r.rel, u.other),
                        format('%s cannot delete other-tenant %s', u.who, r.rel));
    end loop;
  end loop;
  perform tt.as_root();
  -- nothing moved or changed anywhere
  for r in select s.rel, s.cnt_a, s.cnt_b,
       tt.n(format('select count(*) from lectern.%I where tenant_id = %L', s.rel, A)) as a2,
       tt.n(format('select count(*) from lectern.%I where tenant_id = %L', s.rel, B)) as b2 from tt.snap s loop
    perform tt.check(r.cnt_a = r.a2 and r.cnt_b = r.b2, 'row counts unchanged after attack battery: '||r.rel);
  end loop;
end $$;

-- anon: nothing readable except public managed pages of the header's tenant
do $$
declare r record; seen bigint; A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001'; B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002';
begin
  for r in select rel from tt.snap order by rel loop
    perform tt.as_anon('beta');
    seen := tt.n(format('select count(*) from lectern.%I', r.rel));
    if r.rel = 'managed_pages' then
      perform tt.check(seen = 1 and tt.n(format('select count(*) from lectern.managed_pages where tenant_id = %L', B)) = 1,
        'anon+beta header sees exactly beta managed page');
    else
      perform tt.check(seen = 0, 'anon reads 0 rows of '||r.rel);
    end if;
    perform tt.denied(format('update lectern.%I set tenant_id = tenant_id', r.rel), 'anon cannot update '||r.rel);
  end loop;
  perform tt.as_anon('main');
  perform tt.check(tt.n('select count(*) from lectern.managed_pages') = 1
    and tt.n(format('select count(*) from lectern.managed_pages where tenant_id = %L', A)) = 1, 'anon+main header sees only main page');
  perform tt.as_anon();
  perform tt.check(tt.n('select count(*) from lectern.managed_pages') = 0, 'anon without tenant header sees nothing');
  perform tt.as_anon('nosuchtenant');
  perform tt.check(tt.n('select count(*) from lectern.managed_pages') = 0, 'anon with bogus tenant header sees nothing');
  perform tt.as_root();
end $$;

-- ── 3. targeted writes: cross-tenant INSERT, escalation, positive controls ──
do $$
declare A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001'; B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002'; n bigint;
begin
  perform tt.as_user(tt.u('aadmin'));
  -- positive control: an admin can write inside its own tenant, and the default stamps it
  insert into lectern.cohorts (name) values ('A-new-cohort');
  perform tt.check((select tenant_id from lectern.cohorts where name='A-new-cohort') = A, 'insert default stamps caller tenant');
  insert into lectern.courses (title, instructor_id) values ('A-new-course', tt.u('ainstructor'));
  -- explicit cross-tenant inserts
  perform tt.denied(format('insert into lectern.cohorts (name, tenant_id) values (%L,%L)', 'evil', B), 'admin A inserts cohort into B');
  perform tt.denied(format('insert into lectern.announcements (author_id, title, tenant_id) values (%L,%L,%L)', tt.u('aadmin'), 'evil', B), 'admin A inserts announcement into B');
  perform tt.denied(format('insert into lectern.seminary_resources (kind,title,url,tenant_id) values (%L,%L,%L,%L)', 'link','evil','https://x.test',B), 'admin A inserts seminary_resource into B');
  perform tt.denied(format('insert into lectern.managed_pages (slug, tenant_id) values (%L,%L)', 'evil', B), 'admin A inserts managed page into B');
  perform tt.denied(format('insert into lectern.grade_scale_bands (min_pct, letter, tenant_id) values (50,%L,%L)', 'X', B), 'admin A inserts grade band into B');
  perform tt.denied(format('insert into lectern.applications (user_id, tenant_id) values (%L,%L)', tt.u('bstudent'), B), 'admin A inserts application into B');
  -- role/status escalation across tenants
  perform tt.denied(format('update lectern.profiles set role = %L where id = %L', 'admin', tt.u('bstudent')), 'admin A promotes B student');
  perform tt.denied(format('update lectern.profiles set status = %L where id = %L', 'rejected', tt.u('bstudent')), 'admin A rejects B student');
  perform tt.as_user(tt.u('astudent'));
  perform tt.denied(format('update lectern.profiles set tenant_id = %L where id = %L', B, tt.u('astudent')), 'student A moves own profile to B');
  perform tt.denied(format('insert into lectern.enrollments (course_id, student_id, tenant_id) values (%L,%L,%L)', tt.u('bcourse'), tt.u('astudent'), B), 'student A enrolls self in B');
  perform tt.denied(format('insert into lectern.enrollments (course_id, student_id) values (%L,%L)', tt.u('bcourse'), tt.u('astudent')), 'student A enrolls self in B course (default tenant)');
  perform tt.denied(format('insert into lectern.discussion_threads (course_id, author_id, title, body_md) values (%L,%L,%L,%L)', tt.u('bcourse'), tt.u('astudent'), 't', 'b'), 'student A posts thread in B course');
  perform tt.denied(format('insert into lectern.lesson_completions (lesson_id, student_id) values (%L,%L)', tt.u('blesson'), tt.u('astudent')), 'student A completes B lesson');
  perform tt.denied(format('insert into lectern.registration_payments (student_id, kind, amount_cents, status, tenant_id) values (%L,%L,1,%L,%L)', tt.u('astudent'),'registration','pending',B), 'student A opens checkout in B');
  perform tt.denied(format('insert into lectern.quiz_attempts (quiz_id, student_id, attempt_number, answers, score, total) values (%L,%L,9,%L,1,1)', tt.u('aquiz'), tt.u('astudent'), '{}'), 'student cannot insert attempts directly (A)');
  perform tt.as_root();
  perform tt.check((select tenant_id from lectern.profiles where id = tt.u('astudent')) = A, 'student A tenant unchanged');
  perform tt.check((select role from lectern.profiles where id = tt.u('bstudent')) = 'student', 'B student role unchanged');
end $$;

-- ── 4. helper functions are tenant-scoped ───────────────────────────────────
do $$
begin
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(lectern.is_admin(), 'admin A is admin');
  perform tt.check(lectern.current_tenant_id() = 'a1d1c0de-0000-4000-8000-000000000001', 'current_tenant_id = A');
  perform tt.check(lectern.is_course_instructor(tt.u('acourse')), 'admin A is instructor of A course');
  perform tt.check(not lectern.is_course_instructor(tt.u('bcourse')), 'admin A is NOT instructor of B course');
  perform tt.check(not lectern.can_access_course(tt.u('bcourse')), 'admin A cannot access B course');
  perform tt.check(not lectern.can_read_course(tt.u('bcourse')), 'admin A cannot read B course');
  perform tt.check(not lectern.can_browse_course(tt.u('bcourse')), 'admin A cannot browse B course');
  perform tt.as_user(tt.u('bstudent'), 'main');
  perform tt.check(lectern.current_tenant_id() = 'b0b0b0b0-0000-4000-8000-000000000002', 'profile tenant beats header');
  perform tt.check(lectern.is_enrolled(tt.u('bcourse')) and not lectern.is_enrolled(tt.u('acourse')), 'is_enrolled scoped');
  perform tt.check(not lectern.has_completed(tt.u('acourse')), 'has_completed scoped');
  perform tt.as_anon();
  perform tt.check(lectern.current_tenant_id() is null, 'anon current_tenant_id null');
  perform tt.check(not lectern.is_admin() and not lectern.is_staff() and not lectern.is_member(), 'anon has no role');
  perform tt.as_anon('beta');
  perform tt.check(lectern.request_tenant_id() = 'b0b0b0b0-0000-4000-8000-000000000002', 'anon header resolves tenant');
  perform tt.as_root();
end $$;

-- ── 5. RPCs ─────────────────────────────────────────────────────────────────
do $$
declare
  k record; res boolean; ok boolean; d bigint;
  B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002';
begin
  -- soft_delete: every kind, admin A aiming at B's row (and B-staff-only kinds)
  perform tt.as_user(tt.u('aadmin'));
  for k in select * from (values
    ('course','bcourse'),('lesson','blesson'),('assignment','basg'),('quiz','bquiz'),('quiz_question','bqq'),
    ('quiz_option','bo2'),('discussion_thread','bthread'),('cohort','bcohort'),('application','bapp'),
    ('grade_category','bgc'),('manual_grade_item','bmi')) v(kind, tag)
  loop
    begin
      res := lectern.soft_delete(k.kind, tt.u(k.tag));
    exception when others then res := false;
    end;
    perform tt.check(res is not true, 'soft_delete('||k.kind||') of B row by admin A refused');
  end loop;
  -- kinds whose B ids are random rows (ids not derived by tag): use real ids
  for k in
    select 'lesson_attachment' kind, id from lectern.lesson_attachments where false
  loop null; end loop;
  perform tt.as_root();
  for k in select 'lesson_attachment' kind, id from lectern.lesson_attachments where tenant_id = B
    union all select 'course_resource', id from lectern.course_resources where tenant_id = B
    union all select 'course_excerpt', id from lectern.course_excerpts where tenant_id = B
    union all select 'seminary_resource', id from lectern.seminary_resources where tenant_id = B
    union all select 'announcement', id from lectern.announcements where tenant_id = B
    union all select 'discussion_reply', id from lectern.discussion_replies where tenant_id = B
    union all select 'grade_scale_band', id from lectern.grade_scale_bands where tenant_id = B limit 1000
  loop
    perform tt.as_user(tt.u('aadmin'));
    begin
      res := lectern.soft_delete(k.kind, k.id);
    exception when others then res := false;
    end;
    perform tt.check(res is not true, 'soft_delete('||k.kind||') of B row by admin A refused');
  end loop;
  -- an instructor-of-A and a student-of-A as well, against B's course/thread
  perform tt.as_user(tt.u('ainstructor'));
  perform tt.check(lectern.soft_delete('lesson', tt.u('blesson')) is not true, 'instructor A cannot soft_delete B lesson');
  perform tt.as_user(tt.u('astudent'));
  perform tt.check(lectern.soft_delete('discussion_thread', tt.u('bthread')) is not true, 'student A cannot soft_delete B thread');
  perform tt.as_root();
  -- nothing in B was soft-deleted
  perform tt.check(not exists (select 1 from lectern.courses where tenant_id=B and deleted_at is not null), 'B courses untouched');
  perform tt.check(not exists (select 1 from lectern.lessons where tenant_id=B and deleted_at is not null), 'B lessons untouched');
  perform tt.check(not exists (select 1 from lectern.cohorts where tenant_id=B and deleted_at is not null), 'B cohorts untouched');
  perform tt.check(not exists (select 1 from lectern.applications where tenant_id=B and deleted_at is not null), 'B applications untouched');
  perform tt.check(not exists (select 1 from lectern.grade_scale_bands where tenant_id=B and deleted_at is not null), 'B grade bands untouched');
  perform tt.check(not exists (select 1 from lectern.seminary_resources where tenant_id=B and deleted_at is not null), 'B seminary resources untouched');
  -- positive control: admin A deletes an A cohort
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(lectern.soft_delete('cohort', tt.u('acohort')) is true, 'admin A can soft_delete A cohort');
  perform tt.as_root();

  -- decide_application
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(lectern.decide_application(tt.u('bapp'), 'accepted') is false, 'admin A cannot decide B application');
  perform tt.check(lectern.decide_application(tt.u('aapp'), 'accepted') is true, 'admin A decides A application');
  perform tt.as_root();
  perform tt.check((select status from lectern.applications where id = tt.u('bapp')) = 'submitted', 'B application untouched');
  perform tt.check((select status from lectern.applications where id = tt.u('aapp')) = 'accepted', 'A application accepted');
  perform tt.as_user(tt.u('astudent'));
  perform tt.denied(format('select lectern.decide_application(%L, %L)', tt.u('aapp'), 'rejected'), 'student cannot decide applications');

  -- archive_profile / restore_profile (050)
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(lectern.archive_profile(tt.u('bstudent')) is false, 'admin A cannot archive B profile');
  perform tt.denied(format('select lectern.archive_profile(%L)', tt.u('aadmin')), 'admin cannot archive themself');
  perform tt.denied(format('update lectern.profiles set archived_at = now() where id = %L', tt.u('aadmin')), 'admin cannot direct-archive themself');
  perform tt.as_user(tt.u('ainstructor'));
  perform tt.denied(format('select lectern.archive_profile(%L)', tt.u('astudent')), 'instructor cannot archive');
  perform tt.denied(format('update lectern.profiles set archived_at = now() where id = %L', tt.u('astudent')), 'instructor cannot direct-archive a student');
  perform tt.as_user(tt.u('astudent'));
  perform tt.denied(format('select lectern.archive_profile(%L)', tt.u('astudent')), 'student cannot archive');
  perform tt.denied(format('select lectern.restore_profile(%L)', tt.u('astudent')), 'student cannot restore');
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(lectern.archive_profile(tt.u('astudent')) is true, 'admin A archives A student');
  perform tt.check(lectern.archive_profile(tt.u('astudent')) is false, 'archiving twice is a no-op');
  perform tt.as_root();
  perform tt.check((select status::text from lectern.profiles where id = tt.u('astudent')) = 'rejected', 'archive sets status rejected');
  perform tt.check((select archived_by from lectern.profiles where id = tt.u('astudent')) = tt.u('aadmin'), 'archived_by stamped');
  perform tt.check((select archived_at is null from lectern.profiles where id = tt.u('bstudent')), 'B student not archived');
  perform tt.as_user(tt.u('astudent'));
  perform tt.denied(format('update lectern.profiles set archived_at = null, archived_by = null where id = %L', tt.u('astudent')), 'archived user cannot un-archive themself');
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(lectern.restore_profile(tt.u('bstudent')) is false, 'admin A cannot restore B profile');
  perform tt.check(lectern.restore_profile(tt.u('astudent')) is true, 'admin A restores A student');
  perform tt.as_root();
  perform tt.check((select archived_at is null and archived_by is null and status::text = 'rejected' from lectern.profiles where id = tt.u('astudent')), 'restore clears archive only, status stays rejected');
  update lectern.profiles set status = 'approved' where id = tt.u('astudent');  -- put the fixture back

  -- submit_quiz_attempt
  perform tt.as_user(tt.u('astudent'));
  begin
    perform lectern.submit_quiz_attempt(tt.u('bquiz'), '{}'::jsonb);
    raise exception 'ISOLATION FAIL: student A attempted B quiz';
  exception when others then
    if sqlerrm like 'ISOLATION FAIL%' then raise; end if;
    perform tt.ok('submit_quiz_attempt refuses a B quiz ('||sqlerrm||')');
  end;
  perform tt.as_user(tt.u('aadmin'));
  begin
    perform lectern.submit_quiz_attempt(tt.u('bquiz'), '{}'::jsonb);
    raise exception 'ISOLATION FAIL: admin A attempted B quiz';
  exception when others then
    if sqlerrm like 'ISOLATION FAIL%' then raise; end if;
    perform tt.ok('submit_quiz_attempt refuses a B quiz for admin A ('||sqlerrm||')');
  end;
  perform tt.as_user(tt.u('astudent'));
  -- positive control (limit bound: seed already used attempt 1; default limit allows more)
  perform tt.check((lectern.submit_quiz_attempt(tt.u('aquiz'), jsonb_build_object(tt.u('aqq')::text, tt.u('ao1')::text))).tenant_id
                   = 'a1d1c0de-0000-4000-8000-000000000001', 'student A attempts A quiz; attempt stamped tenant A');
  perform tt.as_root();
  perform tt.check(not exists (select 1 from lectern.quiz_attempts where quiz_id = tt.u('bquiz') and attempt_number > 1), 'no attempt landed on B quiz');
end $$;

-- record_link_hit
do $$
declare A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001'; B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002';
begin
  perform tt.as_anon('beta');
  perform lectern.record_link_hit('rl-beta');
  perform tt.as_anon();
  perform lectern.record_link_hit('rl-none');
  perform tt.as_user(tt.u('astudent'), 'beta');
  perform lectern.record_link_hit('rl-a-with-beta-header');
  perform tt.as_root();
  perform tt.check((select tenant_id from lectern.link_hits where slug='rl-beta') = B, 'anon link hit lands in header tenant');
  perform tt.check(not exists (select 1 from lectern.link_hits where slug='rl-none'), 'anon link hit without tenant is dropped');
  perform tt.check((select tenant_id from lectern.link_hits where slug='rl-a-with-beta-header') = A, 'profile tenant beats header on link hit');
end $$;

-- ── 5b. profile-less signed-in user ("request access"): the header names the tenant ──
do $$
declare B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002'; A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001';
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (tt.u('np1'), 'np1@t.test', '{}'), (tt.u('np2'), 'np2@t.test', '{}'), (tt.u('np3'), 'np3@t.test', '{}');
  perform tt.as_user(tt.u('np1'), 'beta');
  perform tt.check(lectern.current_tenant_id() is null, 'profile-less user has no current tenant');
  perform tt.check(lectern.request_tenant_id() = B, 'profile-less user falls back to header tenant');
  perform tt.check(tt.n('select count(*) from lectern.courses') = 0, 'profile-less user reads nothing');
  insert into lectern.profiles (id, email, full_name) values (tt.u('np1'), 'np1@t.test', 'np1');
  perform tt.as_root();
  perform tt.check((select tenant_id from lectern.profiles where id = tt.u('np1')) = B, 'request-access profile lands in header tenant');
  -- header says beta but the row claims main: refused
  perform tt.as_user(tt.u('np2'), 'beta');
  perform tt.denied(format('insert into lectern.profiles (id, email, full_name, tenant_id) values (%L,%L,%L,%L)', tt.u('np2'), 'np2@t.test', 'np2', A),
                    'profile-less user cannot self-insert into a tenant other than the header tenant');
  -- no header at all: refused (NOT NULL / RLS)
  perform tt.as_user(tt.u('np3'));
  perform tt.denied(format('insert into lectern.profiles (id, email, full_name) values (%L,%L,%L)', tt.u('np3'), 'np3@t.test', 'np3'),
                    'profile-less user without a tenant header cannot self-insert');
  perform tt.as_root();
end $$;

-- ── 6. signup trigger, tenants table ────────────────────────────────────────
do $$
declare B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002'; A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001';
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (tt.u('s1'), 's1@t.test', '{"app_source":"lectern","tenant_slug":"beta"}'),
    (tt.u('s2'), 's2@t.test', '{"app_source":"lectern"}'),
    (tt.u('s3'), 's3@t.test', '{"app_source":"lectern","tenant_slug":"nosuch"}'),
    (tt.u('s4'), 's4@t.test', '{"app_source":"other","tenant_slug":"beta"}');
  perform tt.check((select tenant_id from lectern.profiles where id=tt.u('s1')) = B, 'signup tenant_slug=beta -> B');
  perform tt.check((select tenant_id from lectern.profiles where id=tt.u('s2')) = A, 'signup without slug -> Example');
  perform tt.check((select tenant_id from lectern.profiles where id=tt.u('s3')) = A, 'signup unknown slug -> Example');
  perform tt.check(not exists (select 1 from lectern.profiles where id=tt.u('s4')), 'foreign app_source -> no profile');
  perform tt.check((select status::text from lectern.profiles where id=tt.u('s1')) = 'pending', 'new signups are pending');

  perform tt.as_user(tt.u('aadmin'));
  perform tt.check((select count(*) from lectern.tenants) = 1 and (select slug from lectern.tenants) = 'main', 'authed sees only own tenant row');
  perform tt.denied($q$insert into lectern.tenants (slug,name) values ('x','x')$q$, 'admin cannot insert tenants');
  perform tt.denied($q$update lectern.tenants set name='x'$q$, 'admin cannot update tenants');
  perform tt.denied($q$delete from lectern.tenants$q$, 'admin cannot delete tenants');
  perform tt.as_anon();
  perform tt.check(tt.n('select count(*) from lectern.tenants') = 0, 'anon cannot read tenants table');
  perform tt.check((select slug from lectern.resolve_tenant('beta.test')) = 'beta', 'resolve_tenant by host');
  perform tt.check((select slug from lectern.resolve_tenant('LOCALHOST')) = 'main', 'resolve_tenant by host, case-insensitive');
  perform tt.check((select slug from lectern.resolve_tenant('main')) = 'main', 'resolve_tenant by slug');
  perform tt.check(not exists (select 1 from lectern.resolve_tenant('nope.test')), 'resolve_tenant unknown -> none');
  perform tt.as_root();
  -- soft-deleted tenant: its users lose all access
  update lectern.tenants set deleted_at = now() where id = B;
  perform tt.as_user(tt.u('badmin'));
  perform tt.check(tt.n('select count(*) from lectern.courses') = 0, 'users of a soft-deleted tenant see nothing');
  perform tt.check(not lectern.is_admin(), 'admin of a soft-deleted tenant is not admin');
  perform tt.as_anon();
  perform tt.check(not exists (select 1 from lectern.resolve_tenant('beta.test')), 'soft-deleted tenant does not resolve');
  perform tt.as_root();
  update lectern.tenants set deleted_at = null where id = B;
end $$;

-- ── 7. 048 payment insert guard, tiers and instalments; 049 announcement_sends ───────────────
do $$
declare A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001'; B constant uuid := 'b0b0b0b0-0000-4000-8000-000000000002'; ok boolean; r record;
begin
  -- the seeded pending row would collide with the open-row unique index
  perform tt.as_root();
  update lectern.registration_payments set status = 'failed' where student_id = tt.u('astudent');

  perform tt.as_user(tt.u('astudent'));
  -- a student cannot open a row for anything but a course, nor without a tier and plan
  perform tt.denied(format($q$insert into lectern.registration_payments (student_id, kind, amount_cents, status, tenant_id) values (%L,'registration',9900,'pending',%L)$q$, tt.u('astudent'), A), 'student cannot open a registration-fee row');
  perform tt.denied(format($q$insert into lectern.registration_payments (student_id, course_id, kind, amount_cents, status, tenant_id) values (%L,%L,'course',100,'pending',%L)$q$, tt.u('astudent'), tt.u('acourse'), A), 'student cannot open a course row without tier and plan');
  -- amounts are pinned to the price sheet
  perform tt.denied(format($q$insert into lectern.registration_payments (student_id, course_id, kind, amount_cents, status, tier, plan, admin_fee_cents, tenant_id) values (%L,%L,'course',1,'pending','live','full',0,%L)$q$, tt.u('astudent'), tt.u('acourse'), A), 'student cannot underpay pay-in-full');
  perform tt.denied(format($q$insert into lectern.registration_payments (student_id, course_id, kind, amount_cents, status, tier, plan, instalment_no, admin_fee_cents, lessons_through, tenant_id) values (%L,%L,'course',99999,'pending','live','instalment',1,500,4,%L)$q$, tt.u('astudent'), tt.u('acourse'), A), 'student cannot overshoot an instalment');
  perform tt.denied(format($q$insert into lectern.registration_payments (student_id, course_id, kind, amount_cents, status, tier, plan, instalment_no, admin_fee_cents, lessons_through, tenant_id) values (%L,%L,'course',7500,'pending','live','full',1,0,4,%L)$q$, tt.u('astudent'), tt.u('acourse'), A), 'plan full with an instalment number is rejected');
  -- a valid Live full row goes in, with forged PayArc ids and paid_at stripped
  begin
    insert into lectern.registration_payments
      (student_id, course_id, kind, amount_cents, status, tier, plan, admin_fee_cents, payarc_charge_id, payarc_order_id, paid_at, funded_by, tenant_id)
    values (tt.u('astudent'), tt.u('acourse'), 'course', 28000, 'pending', 'live', 'full', 0, 'ch_forged', 'or_forged', now(), 'scholarship', A);
    ok := true;
  exception when others then ok := false; raise notice 'valid pending insert failed: % %', sqlstate, sqlerrm;
  end;
  perform tt.check(ok, 'student can open a correctly priced Live full row');
  perform tt.as_root();
  select * into r from lectern.registration_payments where student_id = tt.u('astudent') and status = 'pending';
  perform tt.check(r.payarc_charge_id is null and r.payarc_order_id is null and r.paid_at is null and r.funded_by = 'student', 'forged PayArc ids, paid_at and funded_by are stripped on insert');
  -- the old per-course unique index is now per instalment: instalment 1 coexists with the open full row? no, same course, so it must be denied for a second OPEN row
  perform tt.as_user(tt.u('astudent'));
  perform tt.denied(format($q$insert into lectern.registration_payments (student_id, course_id, kind, amount_cents, status, tier, plan, admin_fee_cents, tenant_id) values (%L,%L,'course',28000,'pending','live','full',0,%L)$q$, tt.u('astudent'), tt.u('acourse'), A), 'a second open pay-in-full row for the same course is rejected');
  -- the tier is locked once a payment has been made
  perform tt.as_root();
  update lectern.registration_payments set status = 'paid', paid_at = now() where student_id = tt.u('astudent') and status = 'pending';
  perform tt.as_user(tt.u('astudent'));
  perform tt.denied(format($q$update lectern.enrollments set tier = 'recorded' where student_id = %L and course_id = %L$q$, tt.u('astudent'), tt.u('acourse')), 'tier cannot be changed after a paid row');

  -- announcement_sends: service-role only, tenant isolated, no delete
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(tt.n('select count(*) from lectern.announcement_sends') = 0, 'announcement_sends invisible to authenticated users');
  perform tt.denied($q$delete from lectern.announcement_sends$q$, 'announcement_sends cannot be deleted by an admin');
  perform tt.denied(format($q$insert into lectern.announcement_sends (tenant_id, announcement, email) values (%L,'x','x@x.test')$q$, A), 'announcement_sends cannot be written by an admin');
  perform tt.as_anon();
  perform tt.check(tt.n('select count(*) from lectern.announcement_sends') = 0, 'announcement_sends invisible to anon');
  perform tt.as_root();

  -- 056 ai_usage_log: staff insert own rows, cap function sums the tenant only, append-only
  perform tt.as_user(tt.u('ainstructor'));
  perform tt.check(tt.n('select lectern.ai_calls_last_24h()') = 2, 'ai_usage_log: cap function counts only own tenant (A=2, B hidden)');
  begin
    insert into lectern.ai_usage_log (tenant_id, user_id, task, calls) values (A, tt.u('ainstructor'), 'classify', 1);
    ok := true;
  exception when others then ok := false; raise notice 'staff ai_usage insert failed: % %', sqlstate, sqlerrm;
  end;
  perform tt.check(ok, 'ai_usage_log: instructor can log own usage');
  perform tt.check(tt.n('select lectern.ai_calls_last_24h()') = 3, 'ai_usage_log: cap function sees the new row');
  perform tt.denied(format($q$insert into lectern.ai_usage_log (tenant_id, user_id, task, calls) values (%L,%L,'x',1)$q$, B, tt.u('ainstructor')), 'ai_usage_log: cannot insert for tenant B');
  perform tt.denied(format($q$insert into lectern.ai_usage_log (tenant_id, user_id, task, calls) values (%L,%L,'x',1)$q$, A, tt.u('aadmin')), 'ai_usage_log: cannot forge user_id');
  perform tt.denied($q$update lectern.ai_usage_log set calls = 0$q$, 'ai_usage_log: update denied');
  perform tt.denied($q$delete from lectern.ai_usage_log$q$, 'ai_usage_log: delete denied');
  perform tt.as_user(tt.u('astudent'));
  perform tt.check(tt.n('select lectern.ai_calls_last_24h()') = 0, 'ai_usage_log: student cap count is 0 (not staff)');
  perform tt.denied(format($q$insert into lectern.ai_usage_log (tenant_id, user_id, task, calls) values (%L,%L,'x',1)$q$, A, tt.u('astudent')), 'ai_usage_log: student insert denied');
  perform tt.as_anon();
  perform tt.denied('select lectern.ai_calls_last_24h()', 'ai_usage_log: anon cannot call cap function');
  perform tt.as_root();

  -- 051 pipeline_events: admin-only, append-only, tenant isolated
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(tt.n('select count(*) from lectern.pipeline_events') = 1, 'pipeline_events: admin of A sees only A rows');
  perform tt.check(tt.n(format('select count(*) from lectern.pipeline_events where tenant_id = %L', B)) = 0, 'pipeline_events: admin of A sees no B rows');
  begin
    insert into lectern.pipeline_events (tenant_id, email, kind, channel, note, created_by)
      values (A, 'x@x.test', 'contacted', 'call', 'left voicemail', tt.u('aadmin'));
    ok := true;
  exception when others then ok := false; raise notice 'admin pipeline insert failed: % %', sqlstate, sqlerrm;
  end;
  perform tt.check(ok, 'pipeline_events: admin can log an event');
  perform tt.denied(format($q$insert into lectern.pipeline_events (tenant_id, email, kind, created_by) values (%L,'y@x.test','note',%L)$q$, B, tt.u('aadmin')), 'pipeline_events: admin cannot insert for tenant B');
  perform tt.denied(format($q$insert into lectern.pipeline_events (tenant_id, email, kind, created_by) values (%L,'y@x.test','note',%L)$q$, A, tt.u('ainstructor')), 'pipeline_events: admin cannot forge created_by');
  perform tt.denied(format($q$insert into lectern.pipeline_events (tenant_id, email, kind, created_by) values (%L,'Y@x.test','note',%L)$q$, A, tt.u('aadmin')), 'pipeline_events: email must be lower case');
  perform tt.denied(format($q$insert into lectern.pipeline_events (tenant_id, email, kind, created_by) values (%L,'y@x.test','bogus',%L)$q$, A, tt.u('aadmin')), 'pipeline_events: unknown kind rejected');
  perform tt.denied($q$update lectern.pipeline_events set note = 'edited'$q$, 'pipeline_events: update denied');
  perform tt.denied($q$delete from lectern.pipeline_events$q$, 'pipeline_events: delete denied');
  perform tt.as_user(tt.u('ainstructor'));
  perform tt.check(tt.n('select count(*) from lectern.pipeline_events') = 0, 'pipeline_events: instructor sees 0');
  perform tt.denied(format($q$insert into lectern.pipeline_events (tenant_id, email, kind, created_by) values (%L,'y@x.test','note',%L)$q$, A, tt.u('ainstructor')), 'pipeline_events: instructor insert denied');
  perform tt.as_user(tt.u('astudent'));
  perform tt.check(tt.n('select count(*) from lectern.pipeline_events') = 0, 'pipeline_events: student sees 0');
  perform tt.as_anon();
  perform tt.check(tt.n('select count(*) from lectern.pipeline_events') = 0, 'pipeline_events: anon sees 0');
  perform tt.as_root();

  -- 052 lesson_notes: owner-only, no delete, tenant isolated
  perform tt.as_user(tt.u('astudent'));
  perform tt.check(tt.n('select count(*) from lectern.lesson_notes') = 1, 'lesson_notes: student of A sees only own note');
  perform tt.check(tt.n(format('select count(*) from lectern.lesson_notes where tenant_id = %L', B)) = 0, 'lesson_notes: student of A sees no B notes');
  begin
    update lectern.lesson_notes set body_md = 'edited';
    ok := true;
  exception when others then ok := false; raise notice 'student note update failed: % %', sqlstate, sqlerrm;
  end;
  perform tt.check(ok, 'lesson_notes: student can update own note');
  perform tt.denied($q$delete from lectern.lesson_notes$q$, 'lesson_notes: delete denied');
  perform tt.denied(format($q$insert into lectern.lesson_notes (tenant_id, student_id, lesson_id) values (%L,%L,%L)$q$, A, tt.u('astudent'), tt.u('alesson')), 'lesson_notes: second active note for same lesson rejected');
  perform tt.denied(format($q$insert into lectern.lesson_notes (tenant_id, student_id, lesson_id) values (%L,%L,%L)$q$, A, tt.u('ainstructor'), tt.u('alesson')), 'lesson_notes: cannot write a note as someone else');
  perform tt.denied(format($q$insert into lectern.lesson_notes (tenant_id, student_id, lesson_id, body_md) values (%L,%L,%L,repeat('x', 50001))$q$, A, tt.u('astudent'), tt.u('alesson')), 'lesson_notes: body over 50k rejected');
  perform tt.as_user(tt.u('ainstructor'));
  perform tt.check(tt.n('select count(*) from lectern.lesson_notes') = 0, 'lesson_notes: instructor of the course sees 0');
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(tt.n('select count(*) from lectern.lesson_notes') = 0, 'lesson_notes: admin sees 0');
  perform tt.as_anon();
  perform tt.check(tt.n('select count(*) from lectern.lesson_notes') = 0, 'lesson_notes: anon sees 0');
  perform tt.as_root();

  -- 058 worksheet_responses: owner read/write answers only, staff read, tenant isolated, no delete
  perform tt.as_user(tt.u('astudent'));
  perform tt.check(tt.n('select count(*) from lectern.worksheet_responses') = 1, 'worksheet_responses: student of A sees only own');
  perform tt.check(tt.n(format('select count(*) from lectern.worksheet_responses where tenant_id = %L', B)) = 0, 'worksheet_responses: no B rows');
  perform tt.check(tt.n('select count(*) from lectern.assignment_answer_keys') = 0, 'answer key: student cannot read key_json');
  begin
    update lectern.worksheet_responses set answers = '{"0":["x"]}';
    ok := true;
  exception when others then ok := false; raise notice 'student answers update failed: % %', sqlstate, sqlerrm;
  end;
  perform tt.check(ok, 'worksheet_responses: student can update own answers');
  perform tt.denied($q$update lectern.worksheet_responses set result = '{"correct":99,"total":99,"items":{}}'$q$, 'worksheet_responses: student cannot forge result');
  perform tt.denied($q$update lectern.worksheet_responses set submitted_at = now()$q$, 'worksheet_responses: student cannot set submitted_at');
  perform tt.denied($q$delete from lectern.worksheet_responses$q$, 'worksheet_responses: delete denied');
  perform tt.denied(format($q$insert into lectern.worksheet_responses (assignment_id, student_id, answers) values (%L,%L,'{}')$q$, tt.u('aasg'), tt.u('ainstructor')), 'worksheet_responses: cannot write as someone else');
  perform tt.denied(format($q$insert into lectern.worksheet_responses (assignment_id, answers) values (%L,'[]')$q$, tt.u('basg')), 'worksheet_responses: cross-tenant assignment rejected');
  -- submit_worksheet: grades blanks and true/false against key_json, never returns the key
  perform tt.check((select (lectern.submit_worksheet(tt.u('aasg'), 'my answers') ->> 'correct')::int) = 1, 'submit_worksheet: 1 correct of 3 (blank ok, tf wrong x1)');
  perform tt.check(tt.n(format($q$select count(*) from lectern.submissions where assignment_id = %L and body_text like '%%Auto-checked: 1 of 3%%'$q$, tt.u('aasg'))) = 1, 'submit_worksheet: submission carries the auto-check line');
  perform tt.check((select result is not null and submitted_at is not null from lectern.worksheet_responses limit 1), 'submit_worksheet: result and submitted_at recorded');
  perform tt.denied(format($q$select lectern.submit_worksheet(%L, 'x')$q$, tt.u('basg')), 'submit_worksheet: other tenant assignment denied');
  perform tt.denied($q$update lectern.worksheet_responses set attempt = 5$q$, 'worksheet_responses: student cannot set attempt');
  perform tt.check((select lectern.restart_worksheet(tt.u('aasg'))) = 2, 'restart_worksheet: bumps attempt and clears the draft');
  perform tt.check((select answers = '{}'::jsonb and result is null from lectern.worksheet_responses limit 1), 'restart_worksheet: draft cleared');
  perform tt.denied(format($q$select lectern.restart_worksheet(%L)$q$, tt.u('basg')), 'restart_worksheet: other tenant denied');
  perform tt.as_user(tt.u('ainstructor'));
  perform tt.check(tt.n('select count(*) from lectern.worksheet_responses') = 1, 'worksheet_responses: course instructor reads responses');
  perform tt.denied($q$update lectern.worksheet_responses set answers = '{}'$q$, 'worksheet_responses: staff have no write path');
  perform tt.as_user(tt.u('bstudent'), 'beta');
  perform tt.check(tt.n(format('select count(*) from lectern.worksheet_responses where tenant_id = %L', A)) = 0, 'worksheet_responses: B student sees no A rows');
  perform tt.as_anon();
  perform tt.check(tt.n('select count(*) from lectern.worksheet_responses') = 0, 'worksheet_responses: anon sees 0');
  perform tt.as_root();
end $$;

-- ── 060/061: profiles PII is staff + self only; names via member_directory ──
do $$
declare A constant uuid := 'a1d1c0de-0000-4000-8000-000000000001'; ok boolean;
begin
  perform tt.as_user(tt.u('astudent'));
  perform tt.check(tt.n(format('select count(*) from lectern.profiles where id <> %L', tt.u('astudent'))) = 0, 'pii: student reads no other profiles row');
  perform tt.check(tt.n(format('select count(*) from lectern.profiles where id = %L and email is not null', tt.u('astudent'))) = 1, 'pii: student reads own email');
  perform tt.check(tt.n(format('select count(*) from lectern.member_directory where id = %L', tt.u('ainstructor'))) = 1, 'pii: student sees instructor name via member_directory');
  perform tt.check(tt.n(format('select count(*) from lectern.member_directory where tenant_id <> %L', A)) = 0, 'pii: member_directory only own tenant');
  perform tt.check(not exists (select 1 from information_schema.columns where table_schema='lectern' and table_name='member_directory' and column_name='email'), 'pii: member_directory has no email column');
  perform tt.denied(format('update lectern.member_directory set full_name = %L', 'x'), 'pii: member_directory is read-only');
  perform tt.as_root();
  update lectern.profiles set full_name = 'ainstructor@t.test' where id = tt.u('ainstructor');
  perform tt.as_user(tt.u('astudent'));
  perform tt.check(tt.n(format('select count(*) from lectern.member_directory where id = %L and full_name is null', tt.u('ainstructor'))) = 1, 'pii: email-shaped name masked for student');
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(tt.n(format('select count(*) from lectern.member_directory where id = %L and full_name like %L', tt.u('ainstructor'), '%@%')) = 1, 'pii: staff still see the raw name');
  perform tt.as_root();
  update lectern.profiles set full_name = 'ainstructor' where id = tt.u('ainstructor');
  perform tt.as_user(tt.u('bstudent'), 'main');
  perform tt.check(tt.n(format('select count(*) from lectern.member_directory where tenant_id = %L', A)) = 0, 'pii: B student sees no A directory rows');
  perform tt.as_user(tt.u('ainstructor'));
  perform tt.check(tt.n(format('select count(*) from lectern.profiles where id = %L and email is not null', tt.u('astudent'))) = 1, 'pii: instructor reads student email');
  perform tt.check(tt.n(format('select count(*) from lectern.profiles where id = %L and email is not null', tt.u('aadmin'))) = 1, 'pii: instructor reads approved staff email');
  perform tt.as_user(tt.u('aadmin'));
  perform tt.check(tt.n(format('select count(*) from lectern.profiles where id = %L and email is not null', tt.u('astudent'))) = 1, 'pii: admin reads student email');
  perform tt.as_anon('main');
  perform tt.denied('select count(*) from lectern.member_directory', 'pii: anon has no member_directory grant');
  perform tt.as_root();
end $$;

select format('TENANCY ISOLATION: ALL PASSED (%s assertions)', current_setting('tt.pass')) as result;
rollback;
