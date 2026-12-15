# ADR-004: View-as-student — cookie-scoped rendering + staff self-testing writes

**Date**: 2026-07-12  **Status**: Accepted

**Context**: Staff need to preview the student experience and actually test
quizzes/assignments without juggling a shared test-student login. Today the
student write-paths hard-block staff: `submit_quiz_attempt` requires active
enrollment, `submissions_insert_student` and `lesson_completions_insert`
require the enrolled student, and the storage submissions prefix is
enrollment-gated.

**Decision**:
- **Rendering** is a UX-only cookie (`main-view-student`, httpOnly), set and
  cleared by staff-gated server actions (`lib/actions/view-mode.ts`).
  Course-level pages compute `staff = isStaff(profile) && !viewingAsStudent()`
  — the cookie can only ever *subtract* staff affordances, so a student
  forging it changes nothing. It is not a security boundary and RLS never
  consults it.
- **Write-path loosening** (migration 006) is scoped to `is_course_instructor`
  — the course's own instructor or an admin, never other instructors:
  - `submit_quiz_attempt`: access = enrolled OR course staff; the
    attempt-limit check is waived for course staff (retest freely). Student
    limits unchanged.
  - `submissions_insert_student` / `lesson_completions_insert` / storage
    submissions-prefix INSERT: `is_enrolled(...) OR is_course_instructor(...)`.
  - Staff submissions revise via the existing own-ungraded-row policy.
- **Gradebook isolation is structural, not filtered**: rosters/gradebooks
  iterate enrollments; staff are not enrolled, so their test rows never
  surface. No query changes.

**Consequences**:
- (+) One account tests everything; no impersonation surface, no token
  minting, no shared-account data mixing.
- (+) The cookie mechanism adds zero attack surface (subtractive-only).
- (−) Staff test rows (quiz_attempts/submissions) accumulate invisibly —
  acceptable; hard cleanup is console-only per ADR-002. A staff member's own
  "My grades" style views may show their test data; cosmetic, out of scope.
- (−) A compromised staff account can now also write test submissions in own
  courses — negligible marginal risk vs. its existing edit rights (ADR-002
  posture unchanged: still nothing hard-deletable).

**Alternatives Considered**: impersonate a designated test-student via
service-role token minting (true student rows in gradebook, but an
auth-boundary feature with real risk and shared-account data mixing);
UI-preview-only (no real testing — doesn't meet the requirement); per-course
enrollment rows for staff flagged `is_test` (schema churn, gradebook filters
everywhere).
