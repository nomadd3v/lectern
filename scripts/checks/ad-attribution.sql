-- Ad attribution (migration 040) assertions. THROWAWAY local Postgres only, with
-- supabase-stubs.sql + migrations 001..040 applied. Rolls back at the end.
--   scripts/checks/ad-attribution.sh
\set ON_ERROR_STOP on
begin;
create schema tt;
grant usage on schema tt to public;
create function tt.check(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'ATTRIBUTION FAIL: %', label; end if;
  perform set_config('tt.pass', (coalesce(nullif(current_setting('tt.pass', true), ''), '0')::int + 1)::text, true);
end $$;
create function tt.u(tag text) returns uuid language sql immutable as $$ select md5('at:' || tag)::uuid $$;
create function tt.as_root() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.headers', '', true);
end $$;
create function tt.as_user(uid uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '', true);
  set local role authenticated;
end $$;
create function tt.as_anon(slug text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  perform set_config('request.headers', json_build_object('x-tenant-slug', slug)::text, true);
  set local role anon;
end $$;
-- must raise (any error): used for constraint violations
create function tt.rejects(q text, label text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then perform tt.check(true, label || ' [' || sqlstate || ']'); return; end;
  raise exception 'ATTRIBUTION FAIL (accepted): %', label;
end $$;
create function tt.n(q text) returns bigint language plpgsql as $$
declare r bigint;
begin execute q into r; return r; exception when insufficient_privilege then return 0; end $$;

insert into lectern.tenants (id, slug, name, hosts, features, processor)
values ('b0b0b0b0-0000-4000-8000-000000000002', 'beta', 'Beta', array['beta.test'], '{}', 'stripe');
do $$
declare x text; t text;
begin
  foreach t in array array['a','b'] loop
    foreach x in array array['admin','student1','student2','student3'] loop
      insert into auth.users (id, email, raw_user_meta_data)
      values (tt.u(t||x), t||x||'@t.test', jsonb_build_object('app_source','lectern','full_name',t||x,
              'tenant_slug', case t when 'a' then 'main' else 'beta' end));
    end loop;
    update lectern.profiles set status='approved', role='admin' where id = tt.u(t||'admin');
  end loop;
end $$;

-- ── record_link_hit ──────────────────────────────────────────────────────────
select tt.as_anon('main');
select lectern.record_link_hit('fb-local', 'https://fb.test', 'ua', 'carousel-2');
select lectern.record_link_hit('fb-local', null, null, 'carousel-2');
select lectern.record_link_hit('fb-local', null, null, 'video-1');
select lectern.record_link_hit('fb-local');
select lectern.record_link_hit('fb-local', null, null, 'BAD VARIANT!!');
select lectern.record_link_hit('google', p_user_agent => 'x');
select tt.as_anon('beta');
select lectern.record_link_hit('fb-local', null, null, 'carousel-2');
select tt.as_root();
select tt.check((select count(*) from lectern.link_hits where slug='fb-local' and variant='carousel-2' and tenant_id='a1d1c0de-0000-4000-8000-000000000001') = 2, 'variant recorded with main tenant');
select tt.check((select tenant_id from lectern.link_hits where slug='fb-local' and tenant_id <> 'a1d1c0de-0000-4000-8000-000000000001') = 'b0b0b0b0-0000-4000-8000-000000000002', 'beta hit lands in beta tenant');
select tt.check((select count(*) from lectern.link_hits where slug='fb-local' and variant is null and tenant_id='a1d1c0de-0000-4000-8000-000000000001') = 2, 'no variant / malformed variant stored as null');
select tt.check((select count(*) from lectern.link_hits where slug='google') = 1, 'old named-arg call shape works');
select tt.as_anon('main');
select tt.check(tt.n('select count(*) from lectern.link_hits') = 0, 'anon cannot read link_hits');
select tt.rejects($$insert into lectern.link_hits (slug) values ('direct-insert')$$, 'anon cannot INSERT link_hits directly');
select tt.as_root();
select tt.rejects($$insert into lectern.link_hits (slug, variant) values ('x', 'Has Space')$$, 'link_hits.variant check rejects bad value');
select tt.rejects($$insert into lectern.link_hits (slug, variant) values ('x', repeat('a', 33))$$, 'link_hits.variant check rejects >32 chars');
select tt.check(not has_table_privilege('authenticated','lectern.link_hits','DELETE') and not has_table_privilege('anon','lectern.link_hits','DELETE') and not exists (select 1 from pg_policies where schemaname='lectern' and tablename='link_hits' and cmd='DELETE'), 'no DELETE grant or DELETE-only policy on link_hits (ADR-002)');

-- ── applications checks ──────────────────────────────────────────────────────
insert into lectern.applications (user_id, status, submitted_at, source, heard_about, tenant_id)
values
 (tt.u('astudent1'), 'accepted',  now(), 'fb-local:carousel-2', 'facebook_instagram', 'a1d1c0de-0000-4000-8000-000000000001'),
 (tt.u('astudent2'), 'submitted', now(), 'fb-local:video-1',    'friend_family',       'a1d1c0de-0000-4000-8000-000000000001'),
 (tt.u('astudent3'), 'submitted', now(), null,                  null,                  'a1d1c0de-0000-4000-8000-000000000001'),
 (tt.u('bstudent1'), 'submitted', now(), 'fb-local:carousel-2', 'google',              'b0b0b0b0-0000-4000-8000-000000000002');
select tt.rejects($$update lectern.applications set source='Bad Source' where user_id=tt.u('astudent3')$$, 'source rejects uppercase/space');
select tt.rejects($$update lectern.applications set source='a;b' where user_id=tt.u('astudent3')$$, 'source rejects punctuation');
select tt.rejects($$update lectern.applications set source=repeat('a',65) where user_id=tt.u('astudent3')$$, 'source rejects >64 chars');
select tt.rejects($$update lectern.applications set heard_about='tv' where user_id=tt.u('astudent3')$$, 'heard_about rejects unlisted value');

insert into lectern.registration_payments (student_id, kind, status, amount_cents, period, tenant_id)
values (tt.u('astudent1'), 'registration', 'paid', 9900, '2026-27', 'a1d1c0de-0000-4000-8000-000000000001');
insert into lectern.cohorts (id, name, tenant_id) values (tt.u('c'), 'c', 'a1d1c0de-0000-4000-8000-000000000001');
insert into lectern.courses (id, title, status, instructor_id, cohort_id, tenant_id)
values (tt.u('course'), 'c', 'published', tt.u('aadmin'), tt.u('c'), 'a1d1c0de-0000-4000-8000-000000000001');
-- Current model (migration 048): Live pay-in-full $280. The registration row above is a legacy
-- row (the fee is retired, old paid rows are kept and still counted).
insert into lectern.registration_payments (student_id, kind, status, amount_cents, course_id, tier, plan, admin_fee_cents, tenant_id)
values (tt.u('astudent1'), 'course', 'paid', 28000, tt.u('course'), 'live', 'full', 0, 'a1d1c0de-0000-4000-8000-000000000001'),
       (tt.u('astudent2'), 'course', 'pending', 28000, tt.u('course'), 'live', 'full', 0, 'a1d1c0de-0000-4000-8000-000000000001');

-- ── reporting ────────────────────────────────────────────────────────────────
select tt.as_user(tt.u('aadmin'));
select tt.check((select hits from lectern.attribution_by_source() where source='fb-local:carousel-2') = 2, 'report: hits per slug:variant (beta hit excluded)');
select tt.check((select applications from lectern.attribution_by_source() where source='fb-local:carousel-2') = 1, 'report: applications per source (beta app excluded)');
select tt.check((select accepted from lectern.attribution_by_source() where source='fb-local:carousel-2') = 1, 'report: accepted');
select tt.check((select paid_registration from lectern.attribution_by_source() where source='fb-local:carousel-2') = 1, 'report: paid registration');
select tt.check((select paid_course from lectern.attribution_by_source() where source='fb-local:carousel-2') = 1, 'report: paid course');
select tt.check((select paid_course from lectern.attribution_by_source() where source='fb-local:video-1') = 0, 'report: pending course payment not counted');
select tt.check((select applications from lectern.attribution_by_source() where source is null) = 1, 'report: unattributed applications row (source null)');
select tt.check((select applications from lectern.attribution_heard_about() where heard_about='facebook_instagram') = 1, 'heard_about breakdown');
select tt.check((select sum(applications) from lectern.attribution_heard_about()) = 3, 'heard_about excludes other tenant');
select tt.check((select count(*) from lectern.attribution_by_source(now() + interval '1 day') where applications > 0) = 0, 'window excludes rows before since');
select tt.as_user(tt.u('astudent1'));
select tt.check(tt.n('select count(*) from lectern.attribution_by_source()') = 0, 'non-admin gets no report rows');
select tt.check(tt.n('select count(*) from lectern.attribution_heard_about()') = 0, 'non-admin gets no heard_about rows');
select tt.as_anon('main');
select tt.check(tt.n('select count(*) from lectern.attribution_by_source()') = 0, 'anon gets no report rows');
select tt.as_root();

select 'ATTRIBUTION: ALL PASSED (' || current_setting('tt.pass') || ' assertions)';
rollback;
