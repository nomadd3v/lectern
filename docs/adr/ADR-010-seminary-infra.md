# ADR-010 — Seminary-level infrastructure (About, materials flag, announcements)

**Status:** Accepted (2026-07-19; the owner approved building the client's 2026-07-18
feedback list, in-app-only announcements)

## Context

the client's infrastructure list (a design note (not included)) surfaced
three structural gaps:

1. Seminary-wide materials (flyer, instructor bios, track intro) were living
   under a course's Resources tab because there was nowhere else to put them.
2. Course resources had no required-vs-suggested designation — students can't
   tell the core textbook from optional reading.
3. Communication ran through the professor's personal email; there was no in-app
   announcements surface.

## Decision (migration 015)

- **`seminary_pages`** — slug-keyed admin-editable markdown (seeded: `about`).
  Page set is migration-controlled (no INSERT policy); content edits are
  admin-only. Rendered at `/about` with the existing markdown pipeline.
- **`seminary_resources`** — `course_resources`' shape minus `course_id`.
  Staff insert/edit, every approved member reads, ADR-002 soft-delete posture,
  files under the new `seminary/` storage prefix (member-read, staff-write,
  no delete). A new `is_member()` helper names the "approved profile, any
  role" check.
- **`course_resources.requirement`** — `'required' | 'suggested'`, default
  `'suggested'` so no existing row changes meaning. Editable via 008's
  existing UPDATE policy; student Resources page groups by it.
- **`announcements`** — one table, two scopes: `course_id NULL` =
  seminary-wide (staff post, members read), `course_id` set = course
  announcement (that course's instructor posts, course readers read).
  `author_id` must be the poster. No UPDATE policy — an announcement is a
  posted record; correct by soft-delete + repost. Soft-delete by author,
  course instructor (course-scoped), or admin (seminary-wide). **In-app only**
  (the owner 2026-07-19): no email dependency; notification delivery can be added
  later without schema change.

## Alternatives considered

- **Pseudo-course for seminary materials** — rejected: leaks enrollment
  semantics (roster, gradebook, completion) into something that isn't a course.
- **Scope column on `course_resources`** — rejected for the same reason
  ADR-003 rejected the scope-column on lesson_attachments: RLS gets branchy
  and the nullable `course_id` infects every existing query.
- **Email notifications now** — deferred by decision; provider choice
  (Resend/other) and template ownership are their own project.

## Consequences

- New nav surfaces: `/about` (all members) and `/admin/announcements`
  (seminary-wide compose); course announcements compose lives under
  `manage/`; dashboard gains an announcements feed.
- The `seminary/` storage prefix is the third upload rail
  (`lib/storage-paths.ts` gains `seminaryResourcePath`); browser→Storage
  direct upload pattern unchanged.
- soft_delete() gains `seminary_resource` + `announcement` branches (COMPLETE
  body copied forward per the 010/013 lesson).
