# ADR-021: Rolling starts (per-student lesson pacing)

Status: accepted (the owner + Prof. Rivera, 2026-11-16; revised by the owner 2026-12-01)

## Decision

Students no longer wait for a fixed term. Anyone can start on any day; "we just
hold them a week to advancing to the second class." Each active enrollment may
carry `start_on` (any date) and `pace` (`standard` or `intensive`). Lesson k
(0-based, among the course's published, non-deleted lessons in sort order)
unlocks on `start_on + 7 * floor(k / perWeek)` days, with perWeek 1 (standard,
the default and the normal 16-week path) or 2 (intensive). Dates are Eastern.

- `start_on` NULL = unpaced: everything published is visible, exactly as before.
  Existing enrollments are untouched by migration 044.
- `pace` NULL with `start_on` set = standard.
- Projected finish = unlock date of the last lesson + 7 days (16 standard
  lessons from day 0 finish on day 112). Rate-based, not a hard-coded 16 weeks.
- Staff set start date and pace per student on the roster (`setEnrollmentPacing`,
  course instructor or admin). Past dates are allowed (backdating); at most about
  a year ahead.
- The pure arithmetic is `lib/pacing.ts`; the DB-reading wrapper is
  `lib/pacing-server.ts`.

## Enforcement and its limit

Enforced in the app, in four places: the student lesson list (locked rows are not
links), the lesson page (friendly "unlocks on ..." state, no recording or
materials), the mark-complete server action (refuses locked lessons, resolving
the lesson's real course server-side), and the dashboard/next-class card (never
link to a locked class).

**RLS does not enforce pacing.** A student's authenticated session can still read
published lesson rows and signed URLs by calling the API directly. Accepted: the
content is behind approval and login anyway, and pacing is pedagogy (a nudge to
keep a weekly rhythm), not a confidentiality control. Staff and view-as-student
(no enrollment) see every lesson. Completed students (`completed_at` set) are
no longer paced. Quizzes and assignments are not pacing-gated; they are reached
through lessons and the course.

## Due dates

Cohort/term dates mean nothing to a rolling student. For a paced enrollment,
assignment due dates are advisory: no "Overdue" badge or "Late by" fact on the
assignment page, and unsubmitted past-due work in a paced course is dropped from
the dashboard's due/overdue counts. (Late work was already accepted, rule 12.)
No overdue emails exist today. Per-student due date shifting is deliberately not
built.

## Applications

The quick-apply start choice is now an intent (`asap`, `next-month`, `unsure`).
Old stored ISO values ("2026-11-16", "2027-02-15") still display in admin and the
lead email via `lib/start-terms.ts`.

## Rollout

Migration 044 must be applied BEFORE deploying this code: the course, lesson and
dashboard queries select `enrollments.start_on` and `pace`. Regenerate
`lib/supabase/types.ts` afterwards (the two columns were hand-added).
