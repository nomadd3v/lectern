-- 027_lectern_staff_admissions.sql
-- Open admissions to ALL staff: instructors now review,
-- decide, chase documents, and soft-delete applications. This deliberately
-- REVERSES 017's "instructors must NOT see applicant PII" rule — the seminary
-- wants teaching staff working admissions.
--
-- Accepting still flips profiles.status -> approved, which the
-- protect_profile_fields trigger (001) reserves for admins. Rather than loosen
-- that trigger (it also guards role changes), decisions move into a
-- security-definer RPC that does application + profile atomically.

-- SELECT: owner or any staff.
drop policy applications_select on lectern.applications;
create policy applications_select on lectern.applications for select
  using (user_id = auth.uid() or lectern.is_staff());

-- UPDATE (staff): replaces 017's admin-only policy. Decisions themselves go
-- through decide_application() below; this covers ancillary staff edits.
drop policy applications_update_admin on lectern.applications;
create policy applications_update_staff on lectern.applications for update
  using (lectern.is_staff() and deleted_at is null)
  with check (lectern.is_staff());

-- Storage: staff may read applicant documents (signed-URL download authz).
drop policy lectern_storage_applications_select on storage.objects;
create policy lectern_storage_applications_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'applications'
    and (
      (storage.foldername(name))[2] = auth.uid()::text
      or lectern.is_staff()
    )
  );

-- ── decide_application ───────────────────────────────────────────────────────
-- Staff decision in one transaction: stamp the application, and on accept flip
-- the applicant's profile to approved (bypasses protect_profile_fields, which
-- only fires its check for non-admin auth.uid() paths — security definer runs
-- as the function owner but auth.uid() is still the caller, so the explicit
-- is_staff() gate here is the enforcement).
create function lectern.decide_application(p_application_id uuid, p_decision text)
returns boolean
language plpgsql security definer set search_path = '' as $$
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

-- The profiles UPDATE inside the definer still fires protect_profile_fields,
-- which rejects non-admin callers. Recreate the guard to also allow the flip
-- when it originates from staff (status only — role stays admin-only).
create or replace function lectern.protect_profile_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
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

-- ── soft_delete: application branch admin-only -> staff ──────────────────────
-- LESSON LEARNED (010/013/015/017 headers): soft_delete() is whatever migration
-- REPLACED it LAST — this copies 017's COMPLETE body and changes ONLY the
-- `application` branch guard.
create or replace function lectern.soft_delete(p_kind text, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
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
    if not lectern.is_admin() then
      raise exception 'only admins can delete a cohort';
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
    -- Staff (027): admissions is a whole-staff duty now.
    if not lectern.is_staff() then
      raise exception 'only staff can delete an application';
    end if;
    update lectern.applications ap
    set deleted_at = now()
    where ap.id = p_id and ap.deleted_at is null;
    return found;
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;
