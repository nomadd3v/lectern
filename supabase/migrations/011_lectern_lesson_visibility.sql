-- 011_lectern_lesson_visibility.sql
-- authoring-v2 Phase 2 (P2.9): per-lesson draft/published visibility.
-- published_at IS NULL  → draft: visible to course staff only.
-- published_at NOT NULL → published: visible to everyone can_read_course
--                         allows (enrolled, alumni, staff).
--
-- Plan correction (noted per P0.3 protocol): the build plan wrote
-- "not null default now()", but drafts are represented by NULL — the column
-- is NULLABLE with default now(). Same backward-compat outcome the plan
-- intended: existing rows backfill to now() (visible), and the currently
-- deployed app's createLesson omits the column so its inserts default to
-- now() — prod behavior is unchanged until the new composer explicitly
-- inserts NULL for drafts.
--
-- RLS notes:
--   * Staff SELECT stays unconditional on published_at (is_course_instructor
--     branch), so staff can UPDATE published_at to NULL and still SELECT the
--     row — this deliberately avoids the update-into-invisible trap that
--     forced soft_delete into an RPC (see 004). No RPC needed here.
--   * lesson_attachments mirrors the lesson-visibility branch explicitly
--     (its policy restates parent-lesson conditions rather than relying on
--     recursive RLS, matching 003/008 style).

alter table lectern.lessons add column published_at timestamptz default now();

drop policy lessons_select on lectern.lessons;
create policy lessons_select on lectern.lessons for select
  using (
    deleted_at is null
    and (
      lectern.is_course_instructor(course_id)
      or (published_at is not null and lectern.can_read_course(course_id))
    )
  );

drop policy lesson_attachments_select on lectern.lesson_attachments;
create policy lesson_attachments_select on lectern.lesson_attachments for select
  using (
    deleted_at is null
    and exists (
      select 1 from lectern.lessons l
      where l.id = lesson_id and l.deleted_at is null
        and (
          lectern.is_course_instructor(l.course_id)
          or (l.published_at is not null and lectern.can_read_course(l.course_id))
        )
    )
  );
