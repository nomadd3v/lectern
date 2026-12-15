-- 039_lectern_tenancy DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Restores the 038 schema: removes tenancy policies, restores single-column FKs, original
-- keys and the pre-039 function bodies, then drops tenant_id and lectern.tenants.
-- SAFE ONLY WHILE A SINGLE TENANT HAS DATA (it aborts otherwise): dropping tenant_id would
-- merge tenants. Tested by scripts/checks/rollback-039.sh (schema dump diff vs 001..038).
begin;
set local lock_timeout = '5s';

do $$
begin
  if exists (select 1 from lectern.profiles p join lectern.tenants t on t.id = p.tenant_id where t.slug <> 'main')
     or (select count(*) from lectern.tenants where deleted_at is null) > 1 then
    raise exception 'refusing rollback: more than one tenant exists';
  end if;
end $$;

-- policies
do $$
declare t record;
begin
  for t in select c.relname from pg_class c
           where c.relnamespace = 'lectern'::regnamespace and c.relkind = 'r' and c.relname <> 'tenants'
  loop
    execute format('drop policy if exists tenant_isolation on lectern.%I', t.relname);
  end loop;
end $$;

-- composite FKs -> original single-column FKs (same names / ON DELETE)
do $$
declare f record; v_action text;
begin
  for f in
    select c.conname, c.conrelid::regclass as child, c.confrelid::regclass as parent,
           a.attname as child_col, c.confdeltype
    from pg_constraint c
    join pg_class cc on cc.oid = c.conrelid
    join pg_class pc on pc.oid = c.confrelid
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and cc.relnamespace = 'lectern'::regnamespace
      and pc.relnamespace = 'lectern'::regnamespace and pc.relname <> 'tenants'
      and array_length(c.conkey, 1) = 2
      and c.conname <> 'managed_page_versions_slug_fkey' -- handled explicitly below
  loop
    v_action := case f.confdeltype when 'c' then 'on delete cascade' when 'n' then 'on delete set null'
                                   when 'r' then 'on delete restrict' else '' end;
    execute format('alter table %s drop constraint %I', f.child, f.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references %s (id) %s',
                   f.child, f.conname, f.child_col, f.parent, v_action);
  end loop;
end $$;

-- original keys
alter table lectern.managed_page_versions drop constraint managed_page_versions_slug_fkey;
alter table lectern.managed_pages drop constraint managed_pages_pkey;
alter table lectern.managed_pages add constraint managed_pages_pkey primary key (slug);
alter table lectern.managed_page_versions add constraint managed_page_versions_slug_fkey
  foreign key (slug) references lectern.managed_pages (slug);
alter table lectern.seminary_pages drop constraint seminary_pages_pkey;
alter table lectern.seminary_pages add constraint seminary_pages_pkey primary key (slug);
drop index lectern.grade_scale_bands_min_pct_live_idx;
create unique index grade_scale_bands_min_pct_live_idx on lectern.grade_scale_bands (min_pct) where deleted_at is null;

-- pre-039 function bodies (from the 038 schema)
CREATE OR REPLACE FUNCTION lectern.member_role() RETURNS lectern.user_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.role from lectern.profiles p
  where p.id = auth.uid() and p.status = 'approved';
$$;

CREATE OR REPLACE FUNCTION lectern.is_course_instructor(cid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (
    lectern.is_admin() or (
      coalesce(lectern.member_role() = 'instructor', false)
      and exists (
        select 1 from lectern.courses c
        where c.id = cid and c.instructor_id = auth.uid()
      )
    )
  ) and exists (
    select 1 from lectern.courses c
    where c.id = cid and c.deleted_at is null
  );
$$;

CREATE OR REPLACE FUNCTION lectern.is_enrolled(cid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from lectern.enrollments e
    where e.course_id = cid and e.student_id = auth.uid() and e.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION lectern.can_access_course(cid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select lectern.is_course_instructor(cid) or (
    lectern.is_enrolled(cid)
    and exists (
      select 1 from lectern.courses c
      where c.id = cid and c.status = 'published' and c.deleted_at is null
    )
  );
$$;

CREATE OR REPLACE FUNCTION lectern.can_browse_course(cid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select lectern.is_member()
    and exists (
      select 1 from lectern.courses c
      where c.id = cid and c.status = 'published' and c.deleted_at is null
    );
$$;

CREATE OR REPLACE FUNCTION lectern.has_completed(cid uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from lectern.enrollments e
    join lectern.courses c on c.id = e.course_id
    where e.course_id = cid and e.student_id = auth.uid()
      and e.completed_at is not null
      and c.deleted_at is null
  );
$$;

CREATE OR REPLACE FUNCTION lectern.decide_application(p_application_id uuid, p_decision text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid uuid := auth.uid();
  v_user uuid;
begin
  if v_uid is null or not lectern.is_staff() then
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
    and deleted_at is null
    and status in ('submitted', 'accepted', 'rejected')
  returning user_id into v_user;
  if v_user is null then
    return false;
  end if;

  if p_decision = 'accepted' then
    update lectern.profiles
    set status = 'approved'
    where id = v_user;
  end if;
  return true;
end;
$$;

CREATE OR REPLACE FUNCTION lectern.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.raw_user_meta_data ->> 'app_source' = 'lectern' then
    insert into lectern.profiles (id, email, full_name)
    values (
      new.id,
      new.email,
      coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email)
    );
  end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION lectern.protect_profile_fields() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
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

CREATE OR REPLACE FUNCTION lectern.record_link_hit(p_slug text, p_referrer text DEFAULT NULL::text, p_user_agent text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'lectern', 'public'
    AS $$
begin
  if p_slug is null or char_length(p_slug) = 0 or char_length(p_slug) > 64 then
    return;
  end if;

  insert into lectern.link_hits (slug, referrer, user_agent)
  values (
    p_slug,
    left(p_referrer, 512),
    left(p_user_agent, 512)
  );
end;
$$;

CREATE OR REPLACE FUNCTION lectern.submit_quiz_attempt(p_quiz_id uuid, p_answers jsonb) RETURNS lectern.quiz_attempts
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_student uuid := auth.uid();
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

  select q.course_id, q.attempt_limit, q.published_at
    into v_course, v_limit, v_published
  from lectern.quizzes q
  where q.id = p_quiz_id and q.deleted_at is null;
  if v_course is null then
    raise exception 'quiz not found';
  end if;
  if not exists (
    select 1 from lectern.courses c
    where c.id = v_course and c.deleted_at is null
  ) then
    raise exception 'quiz not found';
  end if;
  if not (
    lectern.is_enrolled(v_course)
    or lectern.is_course_instructor(v_course)
  ) then
    raise exception 'not enrolled in this course';
  end if;
  -- NEW (014): drafts are attemptable by course staff only.
  if v_published is null and not lectern.is_course_instructor(v_course) then
    raise exception 'quiz not found';
  end if;

  select count(*) into v_used
  from lectern.quiz_attempts a
  where a.quiz_id = p_quiz_id and a.student_id = v_student;
  -- Course staff test freely; the limit binds students only.
  if v_used >= v_limit and not lectern.is_course_instructor(v_course) then
    raise exception 'attempt limit reached';
  end if;

  select count(*) into v_total
  from lectern.quiz_questions qq
  where qq.quiz_id = p_quiz_id and qq.deleted_at is null;
  if v_total = 0 then
    raise exception 'quiz has no questions';
  end if;

  select count(*) into v_score
  from lectern.quiz_questions qq
  join lectern.quiz_answers qa on qa.question_id = qq.id
  join lectern.quiz_options qo on qo.id = qa.correct_option_id
  where qq.quiz_id = p_quiz_id
    and qq.deleted_at is null
    and qo.question_id = qq.id
    and (p_answers ->> qq.id::text) = qa.correct_option_id::text;

  insert into lectern.quiz_attempts
    (quiz_id, student_id, attempt_number, answers, score, total)
  values (p_quiz_id, v_student, v_used + 1, p_answers, v_score, v_total)
  returning * into v_attempt;

  return v_attempt;
end;
$$;

CREATE OR REPLACE FUNCTION lectern.soft_delete(p_kind text, p_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid uuid := auth.uid();
  v_question uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  if p_kind = 'course' then
    if not lectern.is_admin() then
      raise exception 'only admins can delete a course';
    end if;
    update lectern.courses
    set deleted_at = now()
    where id = p_id and deleted_at is null;
    return found;

  elsif p_kind = 'lesson' then
    update lectern.lessons l
    set deleted_at = now()
    where l.id = p_id and l.deleted_at is null
      and lectern.is_course_instructor(l.course_id);
    return found;

  elsif p_kind = 'lesson_attachment' then
    update lectern.lesson_attachments a
    set deleted_at = now()
    where a.id = p_id and a.deleted_at is null
      and exists (
        select 1 from lectern.lessons l
        where l.id = a.lesson_id and l.deleted_at is null
          and lectern.is_course_instructor(l.course_id)
      );
    return found;

  elsif p_kind = 'assignment' then
    update lectern.assignments a
    set deleted_at = now()
    where a.id = p_id and a.deleted_at is null
      and lectern.is_course_instructor(a.course_id);
    return found;

  elsif p_kind = 'quiz' then
    update lectern.quizzes q
    set deleted_at = now()
    where q.id = p_id and q.deleted_at is null
      and lectern.is_course_instructor(q.course_id);
    return found;

  elsif p_kind = 'quiz_question' then
    update lectern.quiz_questions qq
    set deleted_at = now()
    where qq.id = p_id and qq.deleted_at is null
      and exists (
        select 1 from lectern.quizzes q
        where q.id = qq.quiz_id and q.deleted_at is null
          and lectern.is_course_instructor(q.course_id)
      );
    return found;

  elsif p_kind = 'quiz_option' then
    select o.question_id into v_question
    from lectern.quiz_options o
    where o.id = p_id and o.deleted_at is null;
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
    where o.id = p_id and o.deleted_at is null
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
    where t.id = p_id and t.deleted_at is null
      and (t.author_id = v_uid or lectern.is_course_instructor(t.course_id));
    return found;

  elsif p_kind = 'discussion_reply' then
    update lectern.discussion_replies r
    set deleted_at = now()
    where r.id = p_id and r.deleted_at is null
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
    where cr.id = p_id and cr.deleted_at is null
      and lectern.is_course_instructor(cr.course_id);
    return found;

  elsif p_kind = 'cohort' then
    -- Staff (028): cohort management opened to all staff.
    if not lectern.is_staff() then
      raise exception 'only staff can delete a cohort';
    end if;
    update lectern.cohorts
    set deleted_at = now()
    where id = p_id and deleted_at is null;
    return found;

  elsif p_kind = 'course_excerpt' then
    update lectern.course_excerpts ce
    set deleted_at = now()
    where ce.id = p_id and ce.deleted_at is null
      and lectern.is_course_instructor(ce.course_id);
    return found;

  elsif p_kind = 'seminary_resource' then
    update lectern.seminary_resources sr
    set deleted_at = now()
    where sr.id = p_id and sr.deleted_at is null
      and lectern.is_staff();
    return found;

  elsif p_kind = 'announcement' then
    update lectern.announcements an
    set deleted_at = now()
    where an.id = p_id and an.deleted_at is null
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
    where ap.id = p_id and ap.deleted_at is null;
    return found;

  elsif p_kind = 'grade_category' then
    -- Course staff. Member assignments/quizzes/manual items are NOT touched:
    -- they simply become uncategorized, which the renormalization rule
    -- (ADR-017) handles without changing anyone's already-earned scores.
    update lectern.grade_categories gc
    set deleted_at = now()
    where gc.id = p_id and gc.deleted_at is null
      and lectern.is_course_instructor(gc.course_id);
    return found;

  elsif p_kind = 'manual_grade_item' then
    -- Course staff. Existing manual_grades rows survive (never deleted) but
    -- drop out of every grade because the item is invisible to the queries.
    update lectern.manual_grade_items mi
    set deleted_at = now()
    where mi.id = p_id and mi.deleted_at is null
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
      where b.deleted_at is null and b.id <> p_id
    ) < 2 then
      raise exception 'the grading scale must keep at least two bands';
    end if;
    update lectern.grade_scale_bands b
    set deleted_at = now()
    where b.id = p_id and b.deleted_at is null;
    return found;
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;

-- drop tenancy objects
do $$
declare t record; u record;
begin
  for t in select c.relname from pg_class c
           where c.relnamespace = 'lectern'::regnamespace and c.relkind = 'r' and c.relname <> 'tenants'
  loop
    for u in select conname from pg_constraint
             where conrelid = format('lectern.%I', t.relname)::regclass and contype = 'u'
               and conname = t.relname || '_id_tenant_id_key'
    loop
      execute format('alter table lectern.%I drop constraint %I', t.relname, u.conname);
    end loop;
    execute format('alter table lectern.%I alter column tenant_id drop default', t.relname);
    execute format('alter table lectern.%I drop column tenant_id', t.relname);
  end loop;
end $$;
drop table lectern.tenants;
drop function lectern.tenants_normalize_hosts();
drop function lectern.default_tenant_id();
drop function lectern.request_tenant_id();
drop function lectern.current_tenant_id();
drop function lectern.resolve_tenant(text);

notify pgrst, 'reload schema';
commit;
