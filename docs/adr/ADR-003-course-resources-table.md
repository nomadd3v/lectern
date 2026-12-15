# ADR-003: Dedicated course_resources table for digital textbooks

**Date**: 2026-07-12  **Status**: Accepted

**Context**: The seminary needs course-level textbooks/resources distinct from
per-lesson attachments (the project notes roadmap #1). Two shapes were possible:
widen `lesson_attachments` with a nullable scope, or a dedicated table. the owner
chose a dedicated table (2026-07-12).

**Decision**:
- New table `lectern.course_resources` (migration 005): `course_id` FK
  (cascade), reuses the `attachment_kind` enum (`file`/`link`) with the same
  storage_path/url check constraint as `lesson_attachments`, plus `author`
  (nullable) as textbook metadata. `sort_order` exists for future ordering;
  no reorder UI in v1.
- **ADR-002 posture from day one**: `deleted_at` column; SELECT policy is
  `deleted_at is null and can_access_course(course_id)`; INSERT is
  `is_course_instructor(course_id)`; **no UPDATE and no DELETE policies at
  all** (v1 has no edit feature, so update is denied outright — strictest
  possible surface), and UPDATE/DELETE grants revoked from `authenticated`
  (001's default privileges would otherwise grant them). Soft deletion via a
  new `course_resource` branch in the `soft_delete()` RPC.
- Storage: new `resources/{courseId}/{ts}-{filename}` prefix
  (`resourcePath()` in `lib/storage-paths.ts`), with its own bucket-scoped
  SELECT (course members) and INSERT (course staff) policies on
  `storage.objects`. No storage update/delete policies exist (ADR-002).
- UI: `Resources` tab in both `CourseNav` and the manage layout; upload reuses
  the browser→Storage direct pattern (`ResourceUpload`, modeled on
  `MaterialUpload`); downloads via per-request signed URLs like lesson
  materials.

**Consequences**:
- (+) Clean RLS (no scope-conditional policies on lesson_attachments), room
  for textbook metadata, and a table whose write surface is insert-only +
  soft-delete RPC — nothing to vandalize via UPDATE.
- (−) A title typo means delete + re-add (accepted for v1; an UPDATE policy
  with the ADR-002 USING split can be added when an edit feature ships).
- (−) Some structural duplication with `lesson_attachments` (enum, check
  constraint, upload component) — accepted; their lifecycles differ.

**Alternatives Considered**: scope column on `lesson_attachments` (nullable
`lesson_id` + `course_id` — muddies every existing attachment policy/query and
mixes lifecycles); a generic `attachments` polymorphic table (overkill at this
scale, harder RLS).
