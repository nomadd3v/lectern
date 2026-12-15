-- 039_lectern_tenancy.sql
-- the host platform integration, Phase 1 items 1.1 + 1.2 (a design note (not included)):
-- the LMS becomes multi-tenant IN PLACE. Everything existing is backfilled to the
-- Example tenant, so live behaviour for lms.example.edu is unchanged.
--
-- 1.1  lectern.tenants; tenant_id NOT NULL on every table; composite FKs so a
--      child row can never reference another tenant's parent.
-- 1.2  Tenant isolation in RLS and in every security-definer function.
--
-- Design notes (read before editing):
--  * ISOLATION IS A RESTRICTIVE POLICY on every table (`tenant_isolation`, FOR ALL),
--    AND-ed with every existing permissive policy for every command. One policy per
--    table instead of rewriting 98 policies means a future permissive policy cannot
--    accidentally open a cross-tenant path. scripts/checks/tenancy-isolation.sql
--    asserts every lectern table carries it.
--  * Security-definer functions run as the table owner and BYPASS RLS, so each one
--    carries explicit tenant predicates (soft_delete, submit_quiz_attempt,
--    decide_application, record_link_hit and the is_* / can_* helpers).
--  * Roles stay per-profile (profiles.role). Because a profile belongs to exactly one
--    tenant, is_admin()/is_staff() are tenant-scoped: an admin of tenant A passes the
--    role test, but every row it could touch in tenant B fails tenant_isolation and
--    every definer function filters by current_tenant_id().
--  * One auth.users row = one profile = one tenant (one email cannot hold accounts in
--    two tenants on this Supabase project). Revisit at Phase 2 (shared Host auth).
--  * ADR-002: no DELETE grants are added. tenants has no app write path at all.
--  * Column-add uses `ADD COLUMN ... NOT NULL DEFAULT <const>`: metadata-only on PG11+,
--    so no table rewrite, no row triggers fire (updated_at is NOT bumped) and live
--    rows are backfilled atomically with the add. The default is then swapped for
--    lectern.default_tenant_id().
--  * Uses `ON DELETE SET NULL (col)` (Postgres 15+).

begin;
-- Takes ACCESS EXCLUSIVE locks briefly on every table: give up cleanly (and roll back) rather
-- than queue all traffic behind a stray long transaction. Retry when quiet.
set local lock_timeout = '5s';

-- ── tenants ──────────────────────────────────────────────────────────────────
create table if not exists lectern.tenants (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$'),
  name        text not null,
  hosts       text[] not null default '{}',
  features    jsonb  not null default '{}'::jsonb,
  vocabulary  jsonb  not null default '{}'::jsonb,
  processor   text   not null default 'payarc' check (processor in ('payarc', 'stripe')),
  theme       jsonb  not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

-- A host belongs to at most one live tenant; hosts are stored lower-case.
create or replace function lectern.tenants_normalize_hosts() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.hosts := coalesce(
    (select array_agg(distinct lower(btrim(h))) from unnest(new.hosts) h where btrim(h) <> ''),
    '{}');
  if new.deleted_at is null and exists (
    select 1 from lectern.tenants o
    where o.id <> new.id and o.deleted_at is null and o.hosts && new.hosts
  ) then
    raise exception 'a host is already claimed by another tenant';
  end if;
  return new;
end;
$$;
drop trigger if exists tenants_normalize_hosts on lectern.tenants;
create trigger tenants_normalize_hosts before insert or update on lectern.tenants
  for each row execute function lectern.tenants_normalize_hosts();

insert into lectern.tenants (id, slug, name, hosts, features, vocabulary, processor)
values (
  'a1d1c0de-0000-4000-8000-000000000001', 'main', 'Example Seminary',
  array['lms.example.edu', 'lectern.example.test', 'localhost'],
  jsonb_build_object(
    'applications', true, 'gradebook', true, 'weighted_grades', true,
    'transcripts', true, 'certificates', true, 'cohorts', true,
    'discussions', true, 'quizzes', true, 'payments', true,
    'sessions', true, 'announcements', true),
  '{}'::jsonb, 'payarc')
on conflict (slug) do nothing;

-- ── tenant_id on every table (metadata-only add, backfilled to Example) ───────
do $$
declare
  t record;
  v_default constant uuid := 'a1d1c0de-0000-4000-8000-000000000001';
begin
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'lectern'::regnamespace and c.relkind = 'r'
      and c.relname <> 'tenants'
    order by c.relname
  loop
    if not exists (
      select 1 from pg_attribute a
      where a.attrelid = format('lectern.%I', t.relname)::regclass
        and a.attname = 'tenant_id' and not a.attisdropped
    ) then
      execute format(
        'alter table lectern.%I add column tenant_id uuid not null default %L',
        t.relname, v_default);
    end if;
    if not exists (select 1 from pg_constraint
                   where conrelid = format('lectern.%I', t.relname)::regclass
                     and conname = t.relname || '_tenant_id_fkey') then
      execute format(
        'alter table lectern.%I add constraint %I foreign key (tenant_id) references lectern.tenants(id)',
        t.relname, t.relname || '_tenant_id_fkey');
    end if;
    execute format('create index if not exists %I on lectern.%I (tenant_id)',
      t.relname || '_tenant_id_idx', t.relname);
  end loop;
end $$;

-- ── tenant resolution helpers ────────────────────────────────────────────────
-- The caller's tenant = their profile's tenant (NULL for anon / profile-less users /
-- users of a soft-deleted tenant).
create or replace function lectern.current_tenant_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.tenant_id
  from lectern.profiles p
  join lectern.tenants t on t.id = p.tenant_id and t.deleted_at is null
  where p.id = auth.uid();
$$;

-- Tenant for RLS: the profile's tenant when there is one, otherwise (anon, or a
-- signed-in user with no profile yet) the tenant named by the `x-tenant-slug` request
-- header that the app's Supabase clients send. A header can never override a profile.
-- It only unlocks what policies already grant anon (public managed pages) or lets a
-- profile-less user request access in the tenant of the host they are on.
create or replace function lectern.request_tenant_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    lectern.current_tenant_id(),
    (select t.id from lectern.tenants t
     where t.deleted_at is null
       and t.slug = nullif(btrim(coalesce(
             (nullif(current_setting('request.headers', true), '')::json) ->> 'x-tenant-slug', '')), '')
     limit 1)
  );
$$;

-- Column default for tenant_id on inserts. Service-role / console inserts (no JWT user)
-- fall back to Example so existing scripts keep working while Example is the only live
-- tenant; once another tenant has service-path writes, pass tenant_id explicitly there.
create or replace function lectern.default_tenant_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    lectern.request_tenant_id(),
    case when auth.uid() is null
         then (select t.id from lectern.tenants t where t.slug = 'main' and t.deleted_at is null)
    end
  );
$$;

-- Public tenant lookup for host routing (anon-callable, public columns only).
create or replace function lectern.resolve_tenant(p_key text)
returns table (id uuid, slug text, name text, hosts text[], features jsonb,
               vocabulary jsonb, processor text, theme jsonb)
language sql stable security definer set search_path = '' as $$
  select t.id, t.slug, t.name, t.hosts, t.features, t.vocabulary, t.processor, t.theme
  from lectern.tenants t
  where t.deleted_at is null
    and (t.slug = lower(btrim(p_key)) or lower(btrim(p_key)) = any (t.hosts))
  limit 1;
$$;

alter table lectern.tenants enable row level security;
revoke all on lectern.tenants from anon, authenticated;
grant select on lectern.tenants to authenticated, service_role;
grant insert, update on lectern.tenants to service_role;
drop policy if exists tenants_select on lectern.tenants;
create policy tenants_select on lectern.tenants for select to authenticated
  using (id = (select lectern.current_tenant_id()));

grant execute on function lectern.current_tenant_id(), lectern.request_tenant_id(),
  lectern.default_tenant_id(), lectern.resolve_tenant(text)
  to anon, authenticated, service_role;

-- ── insert defaults ──────────────────────────────────────────────────────────
do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'lectern'::regnamespace and c.relkind = 'r' and c.relname <> 'tenants'
  loop
    execute format('alter table lectern.%I alter column tenant_id set default lectern.default_tenant_id()', t.relname);
  end loop;
end $$;

-- ── per-tenant keys for tenant-owned "singleton" content ─────────────────────
-- slug-keyed pages and the grade scale are per-tenant now. (PostgREST upserts resolve
-- conflicts on the PK, so existing `.upsert({slug,...})` calls keep working.)
alter table lectern.managed_page_versions drop constraint managed_page_versions_slug_fkey;
alter table lectern.managed_pages drop constraint managed_pages_pkey;
alter table lectern.managed_pages add primary key (tenant_id, slug);
alter table lectern.managed_page_versions
  add constraint managed_page_versions_slug_fkey
  foreign key (tenant_id, slug) references lectern.managed_pages (tenant_id, slug);
alter table lectern.seminary_pages drop constraint seminary_pages_pkey;
alter table lectern.seminary_pages add primary key (tenant_id, slug);
drop index if exists lectern.grade_scale_bands_min_pct_live_idx;
create unique index grade_scale_bands_min_pct_live_idx
  on lectern.grade_scale_bands (tenant_id, min_pct) where deleted_at is null;

-- ── composite FKs: child (col, tenant_id) -> parent (id, tenant_id) ──────────
-- Each original single-column FK is REPLACED by a composite one carrying the SAME NAME and
-- ON DELETE action (SET NULL becomes SET NULL (col) so tenant_id is never nulled). Keeping
-- exactly one FK per relationship, under its old name, matters: a second (parallel) FK makes
-- every PostgREST embed (`courses(title)`) ambiguous, and `table!fkey_name` hints keep working.
do $$
declare
  f record;
  v_uq text;
  v_action text;
begin
  for f in
    select c.conname, c.conrelid::regclass as child, cc.relname as child_name,
           c.confrelid::regclass as parent, pc.relname as parent_name,
           a.attname as child_col, c.confdeltype
    from pg_constraint c
    join pg_class cc on cc.oid = c.conrelid
    join pg_class pc on pc.oid = c.confrelid
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = c.confkey[1]
    where c.contype = 'f'
      and cc.relnamespace = 'lectern'::regnamespace
      and pc.relnamespace = 'lectern'::regnamespace
      and cc.relname <> 'tenants' and pc.relname <> 'tenants'
      and array_length(c.conkey, 1) = 1
      and pa.attname = 'id'
    order by cc.relname, c.conname
  loop
    v_uq := f.parent_name || '_id_tenant_id_key';
    if not exists (select 1 from pg_constraint
                   where conrelid = f.parent and conname = v_uq) then
      execute format('alter table %s add constraint %I unique (id, tenant_id)', f.parent, v_uq);
    end if;
    v_action := case f.confdeltype
      when 'c' then 'on delete cascade'
      when 'n' then format('on delete set null (%I)', f.child_col)
      when 'r' then 'on delete restrict'
      else '' end;
    execute format('alter table %s drop constraint %I', f.child, f.conname);
    execute format(
      'alter table %s add constraint %I foreign key (%I, tenant_id) references %s (id, tenant_id) %s',
      f.child, f.conname, f.child_col, f.parent, v_action);
  end loop;
end $$;

-- ── tenant-scoped helper functions (all security definer: explicit predicates) ─
create or replace function lectern.member_role() returns lectern.user_role
language sql stable security definer set search_path = '' as $$
  select p.role from lectern.profiles p
  where p.id = auth.uid() and p.status = 'approved'
    and p.tenant_id = lectern.current_tenant_id();
$$;

create or replace function lectern.is_course_instructor(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (
    lectern.is_admin() or (
      coalesce(lectern.member_role() = 'instructor', false)
      and exists (
        select 1 from lectern.courses c
        where c.id = cid and c.instructor_id = auth.uid()
          and c.tenant_id = lectern.current_tenant_id()
      )
    )
  ) and exists (
    select 1 from lectern.courses c
    where c.id = cid and c.deleted_at is null
      and c.tenant_id = lectern.current_tenant_id()
  );
$$;

create or replace function lectern.is_enrolled(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from lectern.enrollments e
    where e.course_id = cid and e.student_id = auth.uid() and e.status = 'active'
      and e.tenant_id = lectern.current_tenant_id()
  );
$$;

create or replace function lectern.can_access_course(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select lectern.is_course_instructor(cid) or (
    lectern.is_enrolled(cid)
    and exists (
      select 1 from lectern.courses c
      where c.id = cid and c.status = 'published' and c.deleted_at is null
        and c.tenant_id = lectern.current_tenant_id()
    )
  );
$$;

create or replace function lectern.can_browse_course(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select lectern.is_member()
    and exists (
      select 1 from lectern.courses c
      where c.id = cid and c.status = 'published' and c.deleted_at is null
        and c.tenant_id = lectern.current_tenant_id()
    );
$$;

create or replace function lectern.has_completed(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from lectern.enrollments e
    join lectern.courses c on c.id = e.course_id
    where e.course_id = cid and e.student_id = auth.uid()
      and e.completed_at is not null
      and c.deleted_at is null
      and e.tenant_id = lectern.current_tenant_id()
      and c.tenant_id = lectern.current_tenant_id()
  );
$$;
-- is_admin / is_staff / is_member / can_read_course compose member_role() and the
-- functions above, so they inherit the tenant scoping unchanged.

create or replace function lectern.decide_application(p_application_id uuid, p_decision text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := lectern.current_tenant_id();
  v_user uuid;
begin
  if v_uid is null or v_tenant is null or not lectern.is_staff() then
    raise exception 'only staff can decide applications';
  end if;
  if p_decision not in ('accepted', 'rejected') then
    raise exception 'invalid decision: %', p_decision;
  end if;

  update lectern.applications
  set status = p_decision,
      decided_at = now(),
      decided_by = v_uid
  where id = p_application_id
    and tenant_id = v_tenant
    and deleted_at is null
    and status in ('submitted', 'accepted', 'rejected')
  returning user_id into v_user;
  if v_user is null then
    return false;
  end if;

  if p_decision = 'accepted' then
    update lectern.profiles
    set status = 'approved'
    where id = v_user and tenant_id = v_tenant;
  end if;
  return true;
end;
$$;

create or replace function lectern.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
begin
  if new.raw_user_meta_data ->> 'app_source' = 'lectern' then
    -- Tenant from signup metadata (`tenant_slug`); unknown / absent -> Example.
    select t.id into v_tenant from lectern.tenants t
    where t.deleted_at is null
      and t.slug = lower(btrim(coalesce(new.raw_user_meta_data ->> 'tenant_slug', '')));
    if v_tenant is null then
      select t.id into v_tenant from lectern.tenants t
      where t.slug = 'main' and t.deleted_at is null;
    end if;
    insert into lectern.profiles (id, email, full_name, tenant_id)
    values (
      new.id,
      new.email,
      coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email),
      v_tenant
    );
  end if;
  return new;
end;
$$;

-- tenant_id is immutable for every app user (service role / console only).
create or replace function lectern.protect_profile_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.tenant_id is distinct from old.tenant_id then
    raise exception 'tenant cannot be changed';
  end if;
  if auth.uid() is not null and not lectern.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'only admins can change role or approval status';
    end if;
    if new.status is distinct from old.status and not lectern.is_staff() then
      raise exception 'only admins can change role or approval status';
    end if;
  end if;
  return new;
end;
$$;

create or replace function lectern.record_link_hit(
  p_slug text, p_referrer text default null, p_user_agent text default null)
returns void language plpgsql security definer set search_path = 'lectern', 'public' as $$
declare
  v_tenant uuid := lectern.request_tenant_id();
begin
  if p_slug is null or char_length(p_slug) = 0 or char_length(p_slug) > 64 then
    return;
  end if;
  if v_tenant is null then
    return;
  end if;

  insert into lectern.link_hits (slug, referrer, user_agent, tenant_id)
  values (
    p_slug,
    left(p_referrer, 512),
    left(p_user_agent, 512),
    v_tenant
  );
end;
$$;

create or replace function lectern.submit_quiz_attempt(p_quiz_id uuid, p_answers jsonb)
returns lectern.quiz_attempts language plpgsql security definer set search_path = '' as $$
declare
  v_student uuid := auth.uid();
  v_tenant uuid := lectern.current_tenant_id();
  v_course uuid;
  v_limit int;
  v_published timestamptz;
  v_used int;
  v_total int;
  v_score int;
  v_attempt lectern.quiz_attempts;
begin
  if v_student is null then
    raise exception 'not authenticated';
  end if;
  if v_tenant is null then
    raise exception 'quiz not found';
  end if;

  select q.course_id, q.attempt_limit, q.published_at
    into v_course, v_limit, v_published
  from lectern.quizzes q
  where q.id = p_quiz_id and q.deleted_at is null and q.tenant_id = v_tenant;
  if v_course is null then
    raise exception 'quiz not found';
  end if;
  if not exists (
    select 1 from lectern.courses c
    where c.id = v_course and c.deleted_at is null and c.tenant_id = v_tenant
  ) then
    raise exception 'quiz not found';
  end if;
  if not (
    lectern.is_enrolled(v_course)
    or lectern.is_course_instructor(v_course)
  ) then
    raise exception 'not enrolled in this course';
  end if;
  -- (014) drafts are attemptable by course staff only.
  if v_published is null and not lectern.is_course_instructor(v_course) then
    raise exception 'quiz not found';
  end if;

  select count(*) into v_used
  from lectern.quiz_attempts a
  where a.quiz_id = p_quiz_id and a.student_id = v_student and a.tenant_id = v_tenant;
  -- Course staff test freely; the limit binds students only.
  if v_used >= v_limit and not lectern.is_course_instructor(v_course) then
    raise exception 'attempt limit reached';
  end if;

  select count(*) into v_total
  from lectern.quiz_questions qq
  where qq.quiz_id = p_quiz_id and qq.deleted_at is null and qq.tenant_id = v_tenant;
  if v_total = 0 then
    raise exception 'quiz has no questions';
  end if;

  select count(*) into v_score
  from lectern.quiz_questions qq
  join lectern.quiz_answers qa on qa.question_id = qq.id
  join lectern.quiz_options qo on qo.id = qa.correct_option_id
  where qq.quiz_id = p_quiz_id
    and qq.deleted_at is null
    and qq.tenant_id = v_tenant
    and qa.tenant_id = v_tenant
    and qo.question_id = qq.id
    and (p_answers ->> qq.id::text) = qa.correct_option_id::text;

  insert into lectern.quiz_attempts
    (quiz_id, student_id, attempt_number, answers, score, total, tenant_id)
  values (p_quiz_id, v_student, v_used + 1, p_answers, v_score, v_total, v_tenant)
  returning * into v_attempt;

  return v_attempt;
end;
$$;

-- soft_delete (ADR-002): every branch now also requires the target row to be in the caller's tenant.
CREATE OR REPLACE FUNCTION lectern.soft_delete(p_kind text, p_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid uuid := auth.uid();
  v_question uuid;
  v_tenant uuid := lectern.current_tenant_id();
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if v_tenant is null then
    raise exception 'no tenant';
  end if;

  if p_kind = 'course' then
    if not lectern.is_admin() then
      raise exception 'only admins can delete a course';
    end if;
    update lectern.courses
    set deleted_at = now()
    where id = p_id and tenant_id = v_tenant and deleted_at is null;
    return found;

  elsif p_kind = 'lesson' then
    update lectern.lessons l
    set deleted_at = now()
    where l.id = p_id and l.tenant_id = v_tenant and l.deleted_at is null
      and lectern.is_course_instructor(l.course_id);
    return found;

  elsif p_kind = 'lesson_attachment' then
    update lectern.lesson_attachments a
    set deleted_at = now()
    where a.id = p_id and a.tenant_id = v_tenant and a.deleted_at is null
      and exists (
        select 1 from lectern.lessons l
        where l.id = a.lesson_id and l.deleted_at is null
          and lectern.is_course_instructor(l.course_id)
      );
    return found;

  elsif p_kind = 'assignment' then
    update lectern.assignments a
    set deleted_at = now()
    where a.id = p_id and a.tenant_id = v_tenant and a.deleted_at is null
      and lectern.is_course_instructor(a.course_id);
    return found;

  elsif p_kind = 'quiz' then
    update lectern.quizzes q
    set deleted_at = now()
    where q.id = p_id and q.tenant_id = v_tenant and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id);
    return found;

  elsif p_kind = 'quiz_question' then
    update lectern.quiz_questions qq
    set deleted_at = now()
    where qq.id = p_id and qq.tenant_id = v_tenant and qq.deleted_at is null
      and exists (
        select 1 from lectern.quizzes q
        where q.id = qq.quiz_id and q.deleted_at is null
          and lectern.is_course_instructor(q.course_id)
      );
    return found;

  elsif p_kind = 'quiz_option' then
    select o.question_id into v_question
    from lectern.quiz_options o
    where o.id = p_id and o.tenant_id = v_tenant and o.deleted_at is null;
    if v_question is null then
      return false;
    end if;
    -- Invariant 1: the answer key must always point at a live option.
    if exists (
      select 1 from lectern.quiz_answers qa
      where qa.correct_option_id = p_id
    ) then
      raise exception 'this option is the correct answer — pick a new correct answer first';
    end if;
    -- Invariant 2: a question keeps at least two live options.
    if (
      select count(*) from lectern.quiz_options sib
      where sib.question_id = v_question
        and sib.deleted_at is null and sib.id <> p_id
    ) < 2 then
      raise exception 'a question needs at least two answer choices';
    end if;
    update lectern.quiz_options o
    set deleted_at = now()
    where o.id = p_id and o.tenant_id = v_tenant and o.deleted_at is null
      and exists (
        select 1 from lectern.quiz_questions qq
        join lectern.quizzes q on q.id = qq.quiz_id
        where qq.id = o.question_id
          and qq.deleted_at is null and q.deleted_at is null
          and lectern.is_course_instructor(q.course_id)
      );
    return found;

  elsif p_kind = 'discussion_thread' then
    update lectern.discussion_threads t
    set deleted_at = now()
    where t.id = p_id and t.tenant_id = v_tenant and t.deleted_at is null
      and (t.author_id = v_uid or lectern.is_course_instructor(t.course_id));
    return found;

  elsif p_kind = 'discussion_reply' then
    update lectern.discussion_replies r
    set deleted_at = now()
    where r.id = p_id and r.tenant_id = v_tenant and r.deleted_at is null
      and (
        r.author_id = v_uid
        or exists (
          select 1 from lectern.discussion_threads t
          where t.id = r.thread_id and t.deleted_at is null
            and lectern.is_course_instructor(t.course_id)
        )
      );
    return found;

  elsif p_kind = 'course_resource' then
    update lectern.course_resources cr
    set deleted_at = now()
    where cr.id = p_id and cr.tenant_id = v_tenant and cr.deleted_at is null
      and lectern.is_course_instructor(cr.course_id);
    return found;

  elsif p_kind = 'cohort' then
    -- Staff (028): cohort management opened to all staff.
    if not lectern.is_staff() then
      raise exception 'only staff can delete a cohort';
    end if;
    update lectern.cohorts
    set deleted_at = now()
    where id = p_id and tenant_id = v_tenant and deleted_at is null;
    return found;

  elsif p_kind = 'course_excerpt' then
    update lectern.course_excerpts ce
    set deleted_at = now()
    where ce.id = p_id and ce.tenant_id = v_tenant and ce.deleted_at is null
      and lectern.is_course_instructor(ce.course_id);
    return found;

  elsif p_kind = 'seminary_resource' then
    update lectern.seminary_resources sr
    set deleted_at = now()
    where sr.id = p_id and sr.tenant_id = v_tenant and sr.deleted_at is null
      and lectern.is_staff();
    return found;

  elsif p_kind = 'announcement' then
    update lectern.announcements an
    set deleted_at = now()
    where an.id = p_id and an.tenant_id = v_tenant and an.deleted_at is null
      and (
        an.author_id = v_uid
        or (an.course_id is null and lectern.is_admin())
        or (an.course_id is not null and lectern.is_course_instructor(an.course_id))
      );
    return found;

  elsif p_kind = 'application' then
    -- Staff (027): admissions is a whole-staff duty.
    if not lectern.is_staff() then
      raise exception 'only staff can delete an application';
    end if;
    update lectern.applications ap
    set deleted_at = now()
    where ap.id = p_id and ap.tenant_id = v_tenant and ap.deleted_at is null;
    return found;

  elsif p_kind = 'grade_category' then
    -- Course staff. Member assignments/quizzes/manual items are NOT touched:
    -- they simply become uncategorized, which the renormalization rule
    -- (ADR-017) handles without changing anyone's already-earned scores.
    update lectern.grade_categories gc
    set deleted_at = now()
    where gc.id = p_id and gc.tenant_id = v_tenant and gc.deleted_at is null
      and lectern.is_course_instructor(gc.course_id);
    return found;

  elsif p_kind = 'manual_grade_item' then
    -- Course staff. Existing manual_grades rows survive (never deleted) but
    -- drop out of every grade because the item is invisible to the queries.
    update lectern.manual_grade_items mi
    set deleted_at = now()
    where mi.id = p_id and mi.tenant_id = v_tenant and mi.deleted_at is null
      and lectern.is_course_instructor(mi.course_id);
    return found;

  elsif p_kind = 'grade_scale_band' then
    -- Staff (028): grading-scale management opened to all staff.
    if not lectern.is_staff() then
      raise exception 'only staff can change the grading scale';
    end if;
    -- The scale must never be emptied: every rendered grade needs a band to
    -- land in, so keep at least two (a floor plus one cutoff).
    if (
      select count(*) from lectern.grade_scale_bands b
      where b.deleted_at is null and b.id <> p_id and b.tenant_id = v_tenant
    ) < 2 then
      raise exception 'the grading scale must keep at least two bands';
    end if;
    update lectern.grade_scale_bands b
    set deleted_at = now()
    where b.id = p_id and b.tenant_id = v_tenant and b.deleted_at is null;
    return found;
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;

-- ── tenant isolation policy on every table ───────────────────────────────────
-- RESTRICTIVE + FOR ALL: AND-ed with every permissive policy, for SELECT / INSERT /
-- UPDATE / DELETE. (select ...) makes it a once-per-statement initplan.
do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'lectern'::regnamespace and c.relkind = 'r' and c.relname <> 'tenants'
    order by c.relname
  loop
    execute format('alter table lectern.%I enable row level security', t.relname);
    execute format('drop policy if exists tenant_isolation on lectern.%I', t.relname);
    execute format(
      'create policy tenant_isolation on lectern.%I as restrictive for all
         using (tenant_id = (select lectern.request_tenant_id()))
         with check (tenant_id = (select lectern.request_tenant_id()))', t.relname);
  end loop;
end $$;

-- PostgREST caches the schema: pick up new columns / functions / relationships.
notify pgrst, 'reload schema';

commit;
