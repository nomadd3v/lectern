-- 023_lectern_weighted_gradebook.sql
-- Weighted grade categories + manual grade items + one editable letter-grade
-- scale (ADR-017). Models Prof. Rivera's Year 1 seminary gradebook workbook:
-- each course carries its OWN ordered set of weighted categories (e.g.
-- Hermeneutics = Participation 10 / Reading Quizzes 20 / Exegesis Paper 20 /
-- Midterm 20 / Final 30). Categories are per-course, never a global list.
--
-- BACKWARD COMPATIBILITY IS STRUCTURAL: everything here is additive and
-- nullable. A course with zero live grade_categories rows has an empty
-- category set, and lib/grades.ts falls straight through to courseAverage()
-- — the existing flat unweighted average. No existing course changes grade.
--
-- DELETE POSTURE (ADR-002, explicit per new table):
--   grade_categories    — soft delete via soft_delete('grade_category', id);
--                         DELETE grant revoked, no DELETE policy.
--   manual_grade_items  — soft delete via soft_delete('manual_grade_item', id);
--                         DELETE grant revoked, no DELETE policy.
--   manual_grades       — NEVER deleted, not even softly. Clearing a mistaken
--                         participation score is `score = null` (the column is
--                         nullable and null means "not graded"), so there is
--                         no delete path to authorize. DELETE grant revoked.
--   grade_scale_bands   — soft delete via soft_delete('grade_scale_band', id),
--                         admin-only, guarded so the scale can never be
--                         emptied. DELETE grant revoked.
-- Hard delete / restore stay console-only everywhere.
--
-- The "you cannot UPDATE a row into a state you can't SELECT" gotcha applies
-- to every deleted_at column below — hence the RPC, never a direct update.

-- ── grade_categories ────────────────────────────────────────────────────────
-- weight is a percentage POINT value (10 = 10%), not a fraction, because that
-- is how the workbook and the instructors state it. The 100-total rule is a
-- UI-level warning, NOT a constraint: an instructor mid-setup must be allowed
-- to save a partial scheme, and the renormalization rule (ADR-017) makes a
-- non-100 total mathematically harmless.

create table lectern.grade_categories (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id),
  name text not null,
  weight numeric(6, 3) not null default 0
    check (weight >= 0 and weight <= 100),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index grade_categories_course_idx
  on lectern.grade_categories (course_id, sort_order);

alter table lectern.grade_categories enable row level security;

-- SELECT: anyone who can read the course — students need the weighted
-- breakdown on their own grades page. can_read_course() (008) keeps alumni.
create policy grade_categories_select on lectern.grade_categories
  for select using (
    deleted_at is null and lectern.can_read_course(course_id)
  );
create policy grade_categories_insert on lectern.grade_categories
  for insert with check (lectern.is_course_instructor(course_id));
-- Anti-resurrection USING (007 idiom): a deleted row cannot be edited back.
create policy grade_categories_update on lectern.grade_categories
  for update
  using (deleted_at is null and lectern.is_course_instructor(course_id))
  with check (lectern.is_course_instructor(course_id));
revoke delete on lectern.grade_categories from authenticated, anon;

-- ── Existing graded items join a category (nullable = unchanged behaviour) ──
-- on delete set null keeps console-side hard deletion trivial; in-app the
-- category is only ever soft-deleted, and lib/grades.ts treats an item whose
-- category is gone exactly like an uncategorized one.

alter table lectern.assignments
  add column category_id uuid references lectern.grade_categories (id)
  on delete set null;
alter table lectern.quizzes
  add column category_id uuid references lectern.grade_categories (id)
  on delete set null;

create index assignments_category_idx
  on lectern.assignments (category_id);
create index quizzes_category_idx on lectern.quizzes (category_id);

-- ── manual_grade_items ──────────────────────────────────────────────────────
-- The Participation problem: a category whose items have no submission
-- artifact. A manual item is scored straight from the gradebook grid; it has
-- no student-facing submission surface at all (students only ever READ their
-- own score). Same points-out-of-points_possible shape as assignments so the
-- grade math treats all three kinds identically.

create table lectern.manual_grade_items (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references lectern.courses (id),
  category_id uuid references lectern.grade_categories (id)
    on delete set null,
  title text not null,
  points_possible numeric(8, 2) not null default 100
    check (points_possible > 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index manual_grade_items_course_idx
  on lectern.manual_grade_items (course_id, sort_order);

alter table lectern.manual_grade_items enable row level security;

create policy manual_grade_items_select on lectern.manual_grade_items
  for select using (
    deleted_at is null and lectern.can_read_course(course_id)
  );
create policy manual_grade_items_insert on lectern.manual_grade_items
  for insert with check (lectern.is_course_instructor(course_id));
create policy manual_grade_items_update on lectern.manual_grade_items
  for update
  using (deleted_at is null and lectern.is_course_instructor(course_id))
  with check (lectern.is_course_instructor(course_id));
revoke delete on lectern.manual_grade_items from authenticated, anon;

-- ── manual_grades ───────────────────────────────────────────────────────────
-- score is NULLABLE on purpose: null = not graded yet / cleared. That is the
-- whole "delete" story for this table (see header). No deleted_at column,
-- because a null score already hides the grade everywhere it renders.

create table lectern.manual_grades (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references lectern.manual_grade_items (id),
  student_id uuid not null references lectern.profiles (id),
  score numeric(8, 2) check (score >= 0),
  feedback text,
  graded_by uuid references lectern.profiles (id),
  graded_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (item_id, student_id)
);

create index manual_grades_student_idx on lectern.manual_grades (student_id);

alter table lectern.manual_grades enable row level security;

-- SELECT: the student's own row, or course staff. Mirrors submissions_select.
create policy manual_grades_select on lectern.manual_grades
  for select using (
    student_id = auth.uid()
    or exists (
      select 1 from lectern.manual_grade_items mi
      where mi.id = item_id and mi.deleted_at is null
        and lectern.is_course_instructor(mi.course_id)
    )
  );
-- INSERT/UPDATE: course staff only. There is deliberately no student write
-- path — a manual item has no submission.
create policy manual_grades_insert on lectern.manual_grades
  for insert with check (
    exists (
      select 1 from lectern.manual_grade_items mi
      where mi.id = item_id and mi.deleted_at is null
        and lectern.is_course_instructor(mi.course_id)
    )
  );
create policy manual_grades_update on lectern.manual_grades
  for update using (
    exists (
      select 1 from lectern.manual_grade_items mi
      where mi.id = item_id and mi.deleted_at is null
        and lectern.is_course_instructor(mi.course_id)
    )
  ) with check (
    exists (
      select 1 from lectern.manual_grade_items mi
      where mi.id = item_id and mi.deleted_at is null
        and lectern.is_course_instructor(mi.course_id)
    )
  );
revoke delete on lectern.manual_grades from authenticated, anon;

create trigger manual_grades_updated_at
  before update on lectern.manual_grades
  for each row execute function lectern.set_updated_at();

-- ── grade_scale_bands (ONE global letter-grade cutoff table) ────────────────
-- Stored once so no component hardcodes a cutoff. min_pct is a percentage
-- POINT floor, inclusive: a grade of exactly 90 is an A-. The lowest band is
-- the floor (0 = F) and every grade lands in exactly one band.

create table lectern.grade_scale_bands (
  id uuid primary key default gen_random_uuid(),
  min_pct numeric(5, 2) not null check (min_pct >= 0 and min_pct <= 100),
  letter text not null check (length(trim(letter)) between 1 and 4),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Two live bands may not share a floor (the letter would be ambiguous).
create unique index grade_scale_bands_min_pct_live_idx
  on lectern.grade_scale_bands (min_pct) where deleted_at is null;

alter table lectern.grade_scale_bands enable row level security;

-- SELECT: any approved member (015's is_member()) — the scale renders on
-- student grade pages, transcripts, and certificates.
create policy grade_scale_bands_select on lectern.grade_scale_bands
  for select using (deleted_at is null and lectern.is_member());
create policy grade_scale_bands_insert on lectern.grade_scale_bands
  for insert with check (lectern.is_admin());
create policy grade_scale_bands_update on lectern.grade_scale_bands
  for update
  using (deleted_at is null and lectern.is_admin())
  with check (lectern.is_admin());
revoke delete on lectern.grade_scale_bands from authenticated, anon;

-- Default scale (Mark's workbook). Editable in /admin/grade-scale; this seed
-- exists so the app is never scale-less. lib/grades.ts carries the identical
-- list as a last-resort fallback for the pure (non-DB) code path.
insert into lectern.grade_scale_bands (min_pct, letter) values
  (94, 'A'), (90, 'A-'), (87, 'B+'), (84, 'B'), (80, 'B-'),
  (77, 'C+'), (74, 'C'), (70, 'C-'), (0, 'F');

-- ── soft_delete: add grade_category / manual_grade_item / grade_scale_band ──
-- LESSON LEARNED (010/013/015/017 headers): soft_delete() is whatever
-- migration REPLACED it LAST — this copies 017's COMPLETE body (course,
-- lesson, lesson_attachment, assignment, quiz, quiz_question, quiz_option
-- with its two guards, discussion_thread, discussion_reply, course_resource,
-- cohort, course_excerpt, seminary_resource, announcement, application) and
-- appends the three new branches.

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
    if not lectern.is_admin() then
      raise exception 'only admins can change the grading scale';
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
