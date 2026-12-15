# ADR-009 — Quiz draft/published visibility

**Status:** Accepted (2026-07-19, the owner approved the QA-findings batch)

## Context

Post-merge QA (2026-07-19) found that an imported quiz (`acceptQuiz`) is
visible and attemptable by students the instant it is inserted, with
`attempt_limit` hardcoded to 1 and no review window. Root cause is structural:
`quizzes` had no draft state at all — every non-deleted quiz in a readable
course was live. Lessons solved the identical problem in migration 011
(`published_at` nullable, staff-only when NULL).

The same gap silently affects the builder flow (a new quiz is student-visible
while questions are still being added) and course duplication (a copied quiz
cannot be anything but live).

## Decision

Mirror lesson visibility exactly (migration 014):

- `quizzes.published_at timestamptz` nullable, **default `now()`** — existing
  rows and not-yet-updated app inserts stay visible; nothing deployed changes
  behavior until app code writes NULL explicitly (same rollout maneuver as 011).
- RLS: `quizzes_select` / `quiz_questions_select` / `quiz_options_select` gain
  the `is_course_instructor OR (published_at is not null AND can_read_course)`
  branch.
- `submit_quiz_attempt` (SECURITY DEFINER, bypasses RLS) refuses attempts on
  drafts by non-staff with `quiz not found` (existence not leaked); staff
  self-testing (006) still works on drafts.
- App: `createQuiz` and `acceptQuiz` now insert `published_at: null` (draft
  first, publish deliberately); course duplication carries the source's draft
  state; the quiz settings page gets a Visible/Draft toggle
  (`setQuizVisibility`, mirroring `setLessonVisibility`); staff-facing lists
  show a Draft badge; the student-facing list hides drafts under
  view-as-student.

## Alternatives considered

- **Keep quizzes always-live, only fix attempt_limit** — rejected: the review
  window is the actual gap; a wrong-answer-key import goes straight to
  students.
- **`is_open` boolean instead of timestamp** — rejected: `published_at`
  matches lessons (one mental model, one UI pattern) and records *when*.

## Consequences

- Instructors must publish a quiz once after building it — one click on the
  settings page, same as lessons.
- The staff-only UPDATE policy already covers flipping `published_at`; staff
  SELECT is unconditional on it, so no update-into-invisible trap (011's
  analysis applies unchanged).
- e2e fixtures that create quizzes through the app must publish before
  student-attempt checks.
