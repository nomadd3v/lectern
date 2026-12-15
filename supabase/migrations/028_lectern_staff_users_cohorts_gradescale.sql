-- 028_lectern_staff_users_cohorts_gradescale.sql
-- Staff access expansion, part 2: instructors get
--   * STUDENT users — see + approve/reject/revoke student profiles (role
--     changes stay admin-only via protect_profile_fields).
--   * Cohorts — full management including soft-delete.
--   * Grading scale — full management including soft-delete.
--
-- ALSO FIXES A 027 REGRESSION: 027 rebuilt soft_delete() from 017's body,
-- silently dropping 023's grade_category / manual_grade_item /
-- grade_scale_band branches. This file rebuilds from 023's COMPLETE body
-- (the true latest) with the staff guards applied. LESSON LEARNED, again:
-- soft_delete() is whatever migration replaced it LAST — diff against the
-- LIVE prosrc, not a migration file, before copying.

-- ── profiles: staff see + manage STUDENT rows ────────────────────────────────
-- Instructors additionally see student profiles in any status (pending
-- approvals queue) and may update them (status flips; the
-- protect_profile_fields trigger (027 version) still blocks role changes and
-- non-staff status changes).
drop policy profiles_select on lectern.profiles;
create policy profiles_select on lectern.profiles for select
  using (
    id = auth.uid()
    or lectern.is_admin()
    or (lectern.member_role() is not null and status = 'approved')
    or (lectern.is_staff() and role = 'student')
  );

drop policy profiles_update on lectern.profiles;
create policy profiles_update on lectern.profiles for update
  using (
    id = auth.uid()
    or lectern.is_admin()
    or (lectern.is_staff() and role = 'student')
  )
  with check (
    id = auth.uid()
    or lectern.is_admin()
    or (lectern.is_staff() and role = 'student')
  );

-- ── cohorts: create/update for all staff ─────────────────────────────────────
drop policy cohorts_insert on lectern.cohorts;
create policy cohorts_insert on lectern.cohorts for insert
  with check (lectern.is_staff());
drop policy cohorts_update on lectern.cohorts;
create policy cohorts_update on lectern.cohorts for update
  using (deleted_at is null and lectern.is_staff())
  with check (lectern.is_staff());

-- ── grade_scale_bands: create/update for all staff ───────────────────────────
drop policy grade_scale_bands_insert on lectern.grade_scale_bands;
create policy grade_scale_bands_insert on lectern.grade_scale_bands
  for insert with check (lectern.is_staff());
drop policy grade_scale_bands_update on lectern.grade_scale_bands;
create policy grade_scale_bands_update on lectern.grade_scale_bands
  for update
  using (deleted_at is null and lectern.is_staff())
  with check (lectern.is_staff());

-- ── soft_delete: rebuild from 023's complete body + staff guards ─────────────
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
