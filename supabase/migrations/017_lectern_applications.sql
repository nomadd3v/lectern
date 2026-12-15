-- 017_lectern_applications.sql
-- Seminary applications (ADR-011): prospective students apply via a magic-link
-- (authenticated-but-pending) account, fill a multi-section form, and admissions
-- (ADMIN-ONLY) review + accept. Accept flips profiles.status -> approved.
--
-- Design notes (see ADR-011):
--   * Applicant = authenticated but status='pending'; NOT is_member()/is_staff().
--   * SELECT = owner OR is_admin() — instructors must NOT see applicant PII.
--     SELECT is status-independent, so the status machine (draft -> submitted ->
--     accepted|rejected) uses plain gated UPDATEs — NO soft_delete-style RPC
--     needed (the "can't update into a state you can't select" gotcha only bit
--     soft-delete, whose SELECT requires deleted_at is null).
--   * Hybrid schema: typed columns for what admissions filters/decides on +
--     a JSONB `answers` blob for the churn-prone questionnaire (spec not frozen).
--   * ADR-002 posture: no DELETE policy, soft-delete via the RPC branch, storage
--     objects never deleted in-app. Migration 001 default privileges grant DELETE
--     to `authenticated`, so we REVOKE it explicitly.

-- ── applications ─────────────────────────────────────────────────────────────

create table lectern.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references lectern.profiles (id) on delete cascade,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'accepted', 'rejected')),
  -- promoted-to-column fields admissions filters / sorts / decides on:
  full_name text,
  email text,
  education_level text
    check (education_level is null or education_level in
      ('high_school', 'ged', 'associate', 'bachelor', 'master', 'doctorate')),
  -- everything else (testimony, essay, ministry-calling[], references,
  -- character Q&A, agreements, e-signature, diploma storage_path + metadata):
  answers jsonb not null default '{}',
  submitted_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references lectern.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- One active application per profile (drafts + live). Soft-deleted rows freed.
create unique index applications_one_active_per_user
  on lectern.applications (user_id) where deleted_at is null;

create index applications_status_idx
  on lectern.applications (status, submitted_at desc);

alter table lectern.applications enable row level security;

-- SELECT: the applicant sees their own row (any status); admins see all.
-- Deliberately NOT is_staff() — instructors must not see applicant PII.
create policy applications_select on lectern.applications for select
  using (user_id = auth.uid() or lectern.is_admin());

-- INSERT: an applicant creates their own draft.
create policy applications_insert on lectern.applications for insert
  with check (user_id = auth.uid() and status = 'draft');

-- UPDATE (applicant): may edit/submit their OWN row only while it is a draft.
-- USING gates the pre-image (must be their live draft); WITH CHECK gates the
-- post-image (still theirs, and only draft->draft edits or draft->submitted).
create policy applications_update_owner on lectern.applications for update
  using (user_id = auth.uid() and status = 'draft' and deleted_at is null)
  with check (
    user_id = auth.uid()
    and status in ('draft', 'submitted')
    and deleted_at is null
  );

-- UPDATE (admin): admissions decisions on any live row (submitted -> accepted|
-- rejected, set decided_at/decided_by). Permissive policies OR together, so the
-- applicant self-accept path is blocked (fails both WITH CHECKs).
create policy applications_update_admin on lectern.applications for update
  using (lectern.is_admin() and deleted_at is null)
  with check (lectern.is_admin());

-- No DELETE policy (ADR-002); revoke the migration-001 default grant.
revoke delete on lectern.applications from authenticated;

create trigger applications_updated_at
  before update on lectern.applications
  for each row execute function lectern.set_updated_at();

-- ── Storage policies for the applications/ prefix ────────────────────────────
-- applications/{userId}/{ts}-{filename} (lib/storage-paths.ts applicationDocPath).
-- Authorize by OWNERSHIP (path segment [2] = uid), NOT enrollment/membership —
-- applicants are pending, so is_member()/is_enrolled() are false for them.
-- SELECT = owner OR admin (signed-URL download authz); INSERT = owner.
-- No update/delete storage policies (ADR-002).

create policy lectern_storage_applications_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'applications'
    and (
      (storage.foldername(name))[2] = auth.uid()::text
      or lectern.is_admin()
    )
  );

create policy lectern_storage_applications_insert on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'applications'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- ── soft_delete: add the `application` branch ────────────────────────────────
-- LESSON LEARNED (010/013/015 headers): soft_delete() is whatever migration
-- REPLACED it LAST — this copies 015's COMPLETE body (every branch: course,
-- lesson, lesson_attachment, assignment, quiz, quiz_question, quiz_option with
-- its two guards, discussion_thread, discussion_reply, course_resource, cohort,
-- course_excerpt, seminary_resource, announcement) and adds `application`.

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
    -- Admin-only: applications carry sensitive PII; only admissions may remove.
    if not lectern.is_admin() then
      raise exception 'only admins can delete an application';
    end if;
    update lectern.applications ap
    set deleted_at = now()
    where ap.id = p_id and ap.deleted_at is null;
    return found;
  end if;

  raise exception 'unknown soft_delete kind: %', p_kind;
end;
$$;
