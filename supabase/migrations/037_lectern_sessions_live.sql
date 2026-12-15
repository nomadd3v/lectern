-- 037_lectern_sessions_live.sql
-- Online-first sessions (spike a design note (not included) items 1.3 + 1.4).
-- Classes meet live online Mondays 6-9pm ET and every class is recorded.
--
--   courses.starts_on / ends_on   -- course dates (payment deadline = starts_on)
--   lessons.live_at               -- when the live class for this lesson starts (timestamptz)
--   lessons.live_url              -- link to join the live class (unlisted YouTube live etc.)
--   lessons.recording_url         -- replay link, attached after class
--
-- Additive only. The new columns live on existing tables, so the existing RLS
-- policies apply unchanged: students still cannot read draft-course lessons or
-- unpublished (published_at is null) lessons, and only the course instructor /
-- admin can UPDATE them.
--
-- ADR-002 posture is unchanged and explicit: no DELETE policy or grant is added
-- or altered; nothing here is hard-deletable by app roles (lessons/courses
-- soft-delete via the soft_delete RPC).
--
-- NOT YET APPLIED to any database. After applying, regenerate
-- lib/supabase/types.ts (`supabase gen types typescript`).

alter table lectern.courses
  add column starts_on date,
  add column ends_on date,
  add constraint courses_dates_order_check
    check (starts_on is null or ends_on is null or ends_on >= starts_on);

alter table lectern.lessons
  add column live_at timestamptz,
  add column live_url text,
  add column recording_url text,
  add constraint lessons_live_url_https_check
    check (live_url is null or live_url ~* '^https://[^[:space:]]+$'),
  add constraint lessons_recording_url_https_check
    check (recording_url is null or recording_url ~* '^https://[^[:space:]]+$');

-- "Next class" lookups scan upcoming live_at values.
create index lessons_live_at_idx
  on lectern.lessons (live_at)
  where live_at is not null and deleted_at is null;
