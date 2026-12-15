# ADR-005: Completion semantics, cohorts schema, analytics hygiene (stubs v1)

**Date**: 2026-07-12  **Status**: Accepted

**Context**: Building four phase-2 stubs (completion/transcripts,
certificates, cohorts, analytics) required three schema-adjacent decisions.

**Decision**:
1. **Completion = `enrollments.completed_at` only.** Staff mark/unmark via a
   server action (existing `enrollments_update` RLS is already staff-only —
   students cannot self-complete). Enrollment `status` stays `active`:
   flipping it to `completed` would silently drop the student from
   roster/gradebook queries and revoke content access via `is_enrolled()`
   (all filter on `active`). The `completed` enum value remains unused
   headroom until a "past courses" UX exists. Transcripts and certificates
   key exclusively on `completed_at is not null`. Final grade is computed
   live by the existing grade helpers (`lib/grades.ts`) — not snapshotted at
   completion; acceptable while grades are simple averages (revisit if
   weighting ships).
2. **Cohorts table (migration 007)** with the ADR-002 posture from birth:
   `deleted_at`, SELECT for approved members (`member_role() is not null`)
   excluding deleted, INSERT/UPDATE admin-only (UPDATE carries the
   anti-resurrection USING split), no DELETE policy + grant revoked,
   `soft_delete('cohort', …)` branch (admin). `courses.cohort_id` gains a
   real FK (`on delete set null` — hard deletes are console-only anyway; set
   null keeps console cleanup trivial). A soft-deleted cohort simply
   disappears (PostgREST embeds return null) and courses lose their label —
   no cascade to courses.
3. **Analytics counts only enrolled students.** Staff self-testing (ADR-004)
   writes real quiz_attempts/submissions rows for non-enrolled staff;
   dashboards join through active enrollments so those rows never skew
   averages. Certificates/transcripts are enrollment-keyed, so they were
   never exposed. Admin-only page; no new tables — all reads.

**Consequences**:
- (+) Zero behavior change for existing students; completion is reversible
  and purely additive.
- (+) Certificate ID = enrollment UUID gives a stable verifiable reference
  with no new table.
- (−) Transcript grades drift if course content changes after completion
  (live computation) — acceptable at seminary scale, snapshot later if needed.
- (−) The unused `completed` enum value may confuse future readers — this ADR
  is the record of why.

**Alternatives Considered**: status='completed' + widening every
active-filtered query and `is_enrolled()` (invasive, risks access
regressions); grade snapshot column on enrollments at completion time
(premature while grading is a simple average); dedicated certificates table
(no data beyond what enrollment already carries).
