# ADR-002: Soft-delete content lifecycle — no in-app hard deletion

**Date**: 2026-07-12  **Status**: Accepted

**Context**: The LMS needed delete/unpublish/archive affordances, but v1
shipped hard-delete server actions (lessons, attachments — including the
storage object, assignments, quizzes, questions, threads, replies) backed by
RLS DELETE policies. Threat model: a compromised or malicious staff account
(admin included) could permanently destroy course content, student work, and
uploaded files — vandalism with no recovery path. the owner's requirement: nothing
is truly deletable from the app; permanent destruction must require console
access (service role / direct SQL).

**Decision** (migrations `003_lectern_soft_delete.sql` +
`004_lectern_soft_delete_rpc.sql`):
- `deleted_at timestamptz` on the 8 content tables (courses, lessons,
  lesson_attachments, assignments, quizzes, quiz_questions,
  discussion_threads, discussion_replies). Student work (submissions,
  quiz_attempts, enrollments, lesson_completions) gets no flag — it had no
  in-app delete to begin with; enrollments already soften via
  `status='dropped'`.
- Every in-app "delete" action calls the SECURITY DEFINER RPC
  `lectern.soft_delete(p_kind, p_id)` (004), which authorizes per kind
  (course = admin, content = course instructor, posts = author or staff) and
  sets `deleted_at` with definer rights. A direct `UPDATE` can NOT set
  `deleted_at` — Postgres applies SELECT policies to the NEW row of an UPDATE
  that reads the table, and a deleted row is invisible to everyone, so the
  write is rejected as an RLS violation (found empirically; this forced the
  RPC design, same structural pattern as `submit_quiz_attempt`).
- All destructive DELETE policies are dropped (RLS default-deny) and DELETE is
  revoked from `authenticated` (except `lesson_completions`, the one
  legitimate non-destructive delete). Storage delete AND update (overwrite)
  policies on the `lectern` bucket are dropped — upload paths are
  timestamp-unique, so the app never needed them.
- Deleted rows are invisible to every app role (SELECT policies add
  `deleted_at is null`); course liveness is folded into
  `is_course_instructor()` / `can_access_course()`, so one deleted course
  hides and write-locks its whole subtree. `submit_quiz_attempt()` (SECURITY
  DEFINER, bypasses RLS) gets its own liveness guards.
- Anti-resurrection: UPDATE policies carry `USING (… and deleted_at is null)`,
  so a deleted row is invisible to UPDATE and can never be edited or
  un-deleted through PostgREST. There is deliberately no un-delete RPC.
- Course deletion is admin-only via the `protect_course_deleted_at` trigger
  (RLS can't gate a single column; `auth.uid() is null` exempts console SQL).
  Unpublish/archive reuse the existing `courses.status` enum — no per-item
  draft/publish (considered, declined to keep scope contained).

**Console recipes** (service role / SQL editor / management API only):
- Restore: `update lectern.<table> set deleted_at = null where id = '…';`
- Hard delete: `delete from lectern.courses where id = '…';` (FK cascade
  removes the subtree; storage objects under `materials/{courseId}/` and
  `submissions/{courseId}/` must be removed separately — no DB↔storage FK).

**Consequences**:
- (+) A compromised staff account can at worst soft-delete (recoverable) —
  it cannot destroy rows or files, resurrect deleted rows, or overwrite
  uploads.
- (−) Data and storage accrue forever until console cleanup; test/junk purge
  is deliberately deferred (testing in progress as of 2026-07-12) and will be
  a console operation.
- (−) Unique constraints on future tables must consider deleted rows; none of
  the current soft-deleted tables carries a business unique key.
- Residual risk (future work: audit log / row versioning): UPDATE-based
  vandalism is still possible — overwriting `content_md`, retitling, changing
  `quiz_answers.correct_option_id` — and mass-soft-delete, though recoverable,
  is disruptive.
- NOTE: 001's `alter default privileges` still grants DELETE on **future**
  tables — new tables need their DELETE posture decided at creation.

**Alternatives Considered**: Trash/restore UI (more code + a resurrection
surface inside the app; console-only restore is acceptable at seminary scale);
per-item status enums instead of `deleted_at` (six lifecycle columns and far
more policy churn for the same removal need); hard delete + audit log (audit
tells you what you lost, it doesn't get it back).
