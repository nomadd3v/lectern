# lectern — Programmatic API Reference

This describes the **actual external API surface** of lectern: Supabase
PostgREST + RPC + Storage + GoTrue, all governed by Postgres Row Level
Security (RLS) on the `lectern` schema. It is not a bespoke REST API —
the Next.js app itself talks to this exact surface (server actions call the
same PostgREST/RPC endpoints a script or external client would use), so
anything documented here is something the app's own UI can already do for
the calling user's role and nothing more.

**Ground truth for this doc**: `supabase/migrations/001`–`011` (schema,
policies, RPCs — read in full, not skimmed), `lib/supabase/types.ts`
(generated column types), `scripts/e2e-check.mjs` (~130 checks, a living
client of this exact surface — cited inline by check name wherever a
behavior is proven rather than inferred), `docs/business-rules/lms-rules.md`,
and ADR-002 / ADR-004 / ADR-006 / ADR-008.

---

## 1. Overview

Four surfaces, all under one Supabase project:

| Surface | Base | Used for |
|---|---|---|
| PostgREST | `https://<project-ref>.supabase.co/rest/v1/` | CRUD on `lectern` tables |
| RPC | `https://<project-ref>.supabase.co/rest/v1/rpc/<fn>` | `submit_quiz_attempt`, `soft_delete`, and the internal helper functions |
| Storage | `https://<project-ref>.supabase.co/storage/v1/` | File upload/download for the `lectern` bucket |
| Auth (GoTrue) | `https://<project-ref>.supabase.co/auth/v1/` | Password-grant login, signup, token refresh |

`<project-ref>` is `NEXT_PUBLIC_SUPABASE_URL` with the `https://` and
`.supabase.co` stripped — **do not hardcode the ref or any key in this
doc or in scripts**; both live in `.env.local` (gitignored). The anon key
is `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

### Mandatory headers

Every PostgREST/RPC request needs, at minimum:

```
apikey: <anon-key>
Authorization: Bearer <access_token>
Accept-Profile: lectern
Content-Profile: lectern      # writes only (POST/PATCH/DELETE)
Content-Type: application/json
```

`Accept-Profile` / `Content-Profile` select the `lectern` schema —
PostgREST's default schema is `public`, and this project's tables all live
under `lectern` (see `lib/supabase/server.ts` / `client.ts`, both
constructed with `{ db: { schema: "lectern" } }`). Omitting these headers
gets you 404s against `public`, not permission errors.

`apikey` alone (anon, unauthenticated) resolves to `auth.uid() IS NULL` in
every policy — every table policy in this schema requires a non-null
`auth.uid()` for read or write, so an anon-only request returns `[]` or a
write-rejection on every endpoint. The anon key's grant is schema `USAGE`
only, for PostgREST to resolve the schema (see migration 001's grants
section) — it carries no read/write rights by itself.

### The golden rule

**Everything is RLS-enforced.** There is no separate authorization layer —
the Postgres row-level-security policies in `supabase/migrations/` *are*
the API's permission model, and the app's UI has no permissions the API
doesn't also have (and vice versa). A logged-in user's token can do via
`curl` exactly what their role could do by clicking around the app —
nothing more, nothing less. This means:

- A `200` with an empty array from a `GET` frequently means "this row
  exists but you can't see it," not "this row doesn't exist." Don't
  conflate the two (see §7).
- There is no admin bypass endpoint. Even the `admin` role's power is just
  what `lectern.is_admin()` grants inside these same policies.
- The only privilege escalation path is the Postgres `service_role` key
  (project console / migrations), which is never exposed to the app.

---

## 2. Auth

### Password-grant login (curl)

```bash
curl -s -X POST "https://<project-ref>.supabase.co/auth/v1/token?grant_type=password" \
  -H "apikey: <anon-key>" \
  -H "Content-Type: application/json" \
  -d '{"email":"lms-student-test@example.test","password":"ExampleSeminary-Test-2026"}'
```

Response (`200`) includes `access_token` (JWT — carries `sub` = the
`auth.users.id` that `auth.uid()` resolves to in every policy),
`refresh_token`, `expires_in`, and `user`. This exact call is
`scripts/e2e-check.mjs`'s `login()` helper (lines 18–27) — the whole e2e
suite, and by extension this doc's evidence base, runs through it.

**Token lifetime / refresh**: access-token TTL is the Supabase project's
default GoTrue setting — `scripts/configure-auth.mjs` (which does configure
`site_url` and the redirect allow-list) does not override it, so check the
project's Auth settings rather than assuming a number. Refresh with:

```bash
curl -s -X POST "https://<project-ref>.supabase.co/auth/v1/token?grant_type=refresh_token" \
  -H "apikey: <anon-key>" -H "Content-Type: application/json" \
  -d '{"refresh_token":"<refresh_token>"}'
```

### Seeded test accounts (throwaway, dev-only — do not treat as real users)

From `scripts/seed-test-users.mjs`, password `ExampleSeminary-Test-2026` for
all three (also hardcoded in `scripts/e2e-check.mjs`):

| Email | Seeded role |
|---|---|
| `lms-admin-test@example.test` | promoted to admin (`scripts/promote-test-admin.mjs`) |
| `lms-instructor-test@example.test` | approved + promoted to instructor by the admin account in normal use |
| `lms-student-test@example.test` | approved student |

Per `a design note (not included)`'s roadmap, these are slated for deletion
before real launch — do not build tooling that depends on them persisting.

### Signup

`POST /auth/v1/signup` with `data.app_source = "lectern"` in the request
body's metadata is **required**, not optional: `auth.users` is shared
project-wide (historically — see `lib/actions/auth.ts`'s comment and
migration 001's `handle_new_user()` trigger), and the profile-creation
trigger only fires `insert into lectern.profiles` when
`raw_user_meta_data->>'app_source' = 'lectern'`. Skip that field and the
user has an `auth.users` row but no `lectern.profiles` row — every
policy in this schema keys off `profiles`, so they'd be invisible to the
whole app.

```json
{
  "email": "new.student@example.com",
  "password": "...",
  "data": { "app_source": "lectern", "full_name": "New Student" }
}
```

New profiles insert as `role='student', status='pending'` (migration 001
default + the `profiles_insert_self` policy, which only allows
`role='student' AND status='pending'` for self-inserts — see §3). A pending
user is authenticated but sees nothing: `profiles_select`'s third branch
requires `status = 'approved'` for anyone but yourself or an admin, and
`member_role()` (the function nearly every other policy calls) itself
filters `WHERE status = 'approved'` — so a pending user's `member_role()` is
`NULL`, which fails every `is_staff()` / `is_enrolled()` / `can_access_course()`
check schema-wide. An admin must `PATCH profiles?id=eq.<id> {"status":"approved"}`
before the account can do anything (proven by "admin approves student" /
"admin approves instructor + sets role" in the e2e suite).

---

## 3. Resource reference

Access matrix legend: **student** = approved, non-staff, enrolled+active in
the course; **instructor** = the course's own `instructor_id` (or admin);
**admin** = `role='admin'`; **alumni** = a student whose enrollment has
`completed_at` set (`lectern.has_completed`, migration 008) — read-only,
regardless of current enrollment status or course archival. All SELECT
policies additionally require the row's own `deleted_at IS NULL` (and, for
child tables, every ancestor's `deleted_at IS NULL`) — soft-deleted rows are
invisible to literally every role, admin included. **No table in this
schema has a working DELETE policy** except `lesson_completions` (see §7)
— in-app "delete" everywhere else is the `soft_delete()` RPC (§4).

A structural asymmetry worth calling out up front: **`courses` SELECT uses
`is_staff()`** (any instructor or admin, unconditionally) **while every
content table under it uses `can_access_course()`/`can_read_course()`**
(ownership- or enrollment-gated). So an instructor can `GET courses` and see
*every* non-deleted course in the LMS, including other instructors' drafts
— but hitting `GET lessons?course_id=eq.<other instructor's course>` comes
back empty, because lessons gate on `is_course_instructor` (owner-only).
This is an intentional-looking "see the catalog, can't touch the contents"
shape, not a bug, but it means "instructor" in the matrix below means two
different things depending on the row.

### `profiles`
One row per approved-or-pending user (`id` = `auth.users.id`). Columns:
`email, full_name, role, status, avatar_url`.

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| student/instructor (approved) | own row + all `status='approved'` rows | — | own row (name/avatar only — see below) |
| pending (not yet approved) | own row only | self, `role='student' AND status='pending'` only | own row (same field restriction) |
| admin | all rows | — | any row, any field |

`role`/`status` changes are blocked for non-admins by the
`protect_profile_fields` trigger even on your own row — "student
self-promotion blocked" in the e2e suite proves `PATCH profiles {role:
"admin"}` as the student themself is rejected. This is rule 2 in
`lms-rules.md`: no self-promotion, full stop.

### `courses`
`title, description, status (draft|published|archived), instructor_id,
cohort_id, sort_order, deleted_at`.

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| student | published + actively-enrolled only | — | — |
| alumni | own completed course, any status (`has_completed`) | — | — |
| instructor (any) | **all** non-deleted courses | own (`instructor_id = self`) | own courses only |
| admin | all | any `instructor_id` | any course |

Course deletion is admin-only via the `soft_delete('course', id)` RPC and
is additionally trigger-enforced (`protect_course_deleted_at` blocks even a
direct instructor `UPDATE ... SET deleted_at`) — "non-admin course delete
rejected" in the e2e suite. Draft/published/archived is a plain `status`
UPDATE, not a delete.

### `lessons`
`title, section_title, content_md, sort_order, published_at, deleted_at`.

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| student | only where `published_at IS NOT NULL` (migration 011) | — | — |
| alumni | same, published only | — | — |
| instructor (own course) | **all**, draft and published | yes | yes |
| admin | all | yes (any course) | yes |

`published_at IS NULL` = draft, staff-only ("lesson-visibility-rls-student-blind-to-drafts").
Legacy rows and any insert that omits `published_at` default to `now()`
(visible) — the column's default preserves pre-migration-011 behavior
("lesson-visibility-default-keeps-old-rows-visible"). Flipping a draft to
published is a plain instructor `UPDATE`, not an RPC — staff SELECT is
unconditional on `published_at`, so the row never becomes invisible to its
own editor mid-update (011 deliberately avoids the trap that forced
`soft_delete` into an RPC — see §4).

### `lesson_attachments`
`kind (file|link), title, storage_path, url, mime_type, size_bytes,
sort_order, deleted_at`. Mirrors the parent lesson's visibility exactly
(including the draft/published branch as of 011) — same matrix as
`lessons`, scoped by `lesson_id`.

### `lesson_completions`
Composite PK `(lesson_id, student_id)`, `completed_at`.

| | SELECT | INSERT | DELETE |
|---|---|---|---|
| student | own rows | own row, if enrolled (or course staff, migration 006) | own row |
| instructor | own course's rows | own row, own course (self-testing) | — |
| admin | (via is_course_instructor) | — | — |

This is the **one surviving in-app DELETE** in the whole schema (rule 9 —
students may un-mark their own completion; it's the one non-destructive
delete). No UPDATE policy exists — you delete-and-reinsert, not edit.

### `assignments`
`title, instructions_md, due_at, points_possible, deleted_at`. Same shape
as `lessons` pre-011 (no draft/publish split): SELECT = `can_read_course`
(student/alumni/staff), INSERT/UPDATE = course instructor only. No DELETE.

### `submissions`
`body_text, file_path, submitted_at, score, feedback, graded_by, graded_at`.
One row per `(assignment_id, student_id)`.

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| student (own) | own row | own row, only while `score/graded_by/graded_at` are all null, if enrolled (or staff self-testing) | own row, **only while ungraded** — WITH CHECK re-enforces null grade fields |
| instructor (course) | all submissions for the course | staff self-testing, own row (ADR-004) | any submission, any time (grading) |
| admin | via is_course_instructor | — | — |

"graded submission locked" proves a student's `PATCH` after grading is
rejected (0 rows / 4xx). Note this policy checks `student_id = auth.uid()`
directly, not `can_read_course` — so an alumni's own past submission stays
visible even without the `has_completed` helper, since it's their own row
either way.

### `quizzes`
`title, description, attempt_limit, deleted_at`. Same shape as
`assignments`: SELECT = `can_read_course`, INSERT/UPDATE = course
instructor. No DELETE (soft via RPC).

### `quiz_questions`
`prompt, kind (multiple_choice|true_false), sort_order, deleted_at`. Scoped
through the parent quiz — same matrix as `quizzes`.

### `quiz_options`
`label, sort_order, deleted_at` (deleted_at added in migration 009 — see
§4 for the removal invariants). **Deliberately carries no correctness
flag** — students CAN read option labels (needed to render the quiz form),
just never which one is correct.

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| student/alumni | yes (`can_read_course`, via question→quiz) | — | — |
| instructor (course) | yes | yes | yes |

### `quiz_answers`
PK `question_id`, `correct_option_id`. **Staff-only, full stop** — the one
table where even alumni get nothing; its SELECT uses `is_course_instructor`
directly, not `can_read_course`.

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| student (any status) | **none** | — | — |
| alumni | **none** | — | — |
| instructor (course) | yes | yes | yes |
| admin | via is_course_instructor | yes | yes |

"answer key hidden from student" proves `GET quiz_answers` as a student
returns `[]` even for a quiz they're actively enrolled in and taking. This
is rule 13 in `lms-rules.md`: correct answers are never readable by
students, before/during/after an attempt.

### `quiz_attempts`
`attempt_number, answers (jsonb), score, total, submitted_at`. **No INSERT
or UPDATE policy exists at all** — the only way a row is created is the
`submit_quiz_attempt` RPC (§4), which runs as `SECURITY DEFINER` and writes
past RLS internally after its own checks. A direct `POST` (forged score) is
rejected outright — "forged quiz attempt blocked."

| | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| student | own attempts only | — (RPC only) | — | — |
| instructor (course) | all attempts for the course | — | — | — |
| admin | via is_course_instructor | — | — | — |

Migration 001 shipped a `quiz_attempts_delete_staff` policy but **003
dropped it** along with every other content DELETE policy — the final
state (what's live today) has no delete path for attempts whatsoever, staff
included. (This is the exact trap the advisor flagged: reading 001 alone
gives the wrong answer here — always check what a later migration replaced
or dropped.)

### `discussion_threads` / `discussion_replies`
Threads: `title, body_md, pinned, deleted_at`. Replies: `parent_reply_id,
body_md, deleted_at` (one level of nesting, rule 16).

| | SELECT | INSERT | UPDATE | pin/unpin |
|---|---|---|---|---|
| student/alumni | `can_read_course` | own post, `can_access_course` (**alumni excluded** — write path is `can_access_course`, not `can_read_course`) | own post only | **blocked** |
| instructor (course) | yes | yes | any post in the course (moderation) | yes |
| admin | via is_course_instructor | yes | yes | yes |

Pinning is staff-only **at the database layer** via the
`protect_thread_pinned` trigger (migration 008) — the author-update policy
technically covers the `pinned` column too, but the trigger intercepts any
`pinned` change from a non-instructor and raises. "student cannot pin own
thread" / "instructor pins thread" prove both sides. "alumni writes
blocked (archived course)" proves the write-path gate (`can_access_course`,
which requires live enrollment + published status, not just
`has_completed`) locks out a completed-and-now-archived student from new
posts even though they can still read everything.

### `enrollments`
`status (active|completed|dropped), enrolled_by, completed_at`. One row
per `(course_id, student_id)`.

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| student | own rows | — (rule 5: no self-enroll) | — |
| instructor (course) | course's rows | yes | yes (status, `completed_at`) |
| admin | via is_course_instructor | yes | yes |

**Completion is tracked via `completed_at`, not `status='completed'`** —
despite the `enrollment_status` enum having a `completed` value, "instructor
marks course complete" asserts `status` stays `'active'` after stamping
`completed_at`. Treat the enum value as effectively unused by the current
app logic; don't assume setting `status='completed'` does anything beyond
what a plain status change does. No DELETE — "drop" a student via
`status='dropped'`, which (per migration 008) still leaves them read access
if they'd already completed (alumni), or no access at all if not.

### `cohorts`
`name, starts_on, ends_on, sort_order, deleted_at`. Admin-owned terms;
`courses.cohort_id` FKs here (`ON DELETE SET NULL`).

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| any approved member | yes (just needs `member_role() IS NOT NULL`) | — | — |
| instructor | yes | **blocked** ("non-admin cohort insert blocked") | — |
| admin | yes | yes | yes |

Assigning a course to a cohort is a `courses.cohort_id` UPDATE (an
instructor-of-course action, per the `courses` matrix), not a `cohorts`
write.

### `course_resources`
Per-course "textbook library" (ADR-003): `kind, title, author, storage_path,
url, mime_type, size_bytes, sort_order, deleted_at`.

| | SELECT | INSERT | UPDATE |
|---|---|---|---|
| student/alumni | `can_read_course` | **blocked** ("student resource insert blocked") | **blocked** |
| instructor (course) | yes | yes | yes (migration 008 added metadata edits — 005 shipped with no UPDATE at all) |
| admin | via is_course_instructor | yes | yes |

---

## 4. RPCs

### `submit_quiz_attempt(p_quiz_id uuid, p_answers jsonb) → quiz_attempts`

The only way a `quiz_attempts` row is ever created — `SECURITY DEFINER`,
bypasses RLS internally after its own auth checks (same structural pattern
as `soft_delete`).

**`p_answers` shape**: a JSON object mapping each `quiz_question.id` (as a
string key) to the selected `quiz_option.id`:
```json
{ "3fa85f64-...-question1": "3fa85f64-...-optionA", "...": "..." }
```
Unanswered questions can simply be omitted from the object — the scoring
join only counts matches, it doesn't require full coverage.

**Scoring**: server-side only. Counts `quiz_questions` (non-deleted) whose
`p_answers ->> question_id::text` equals `quiz_answers.correct_option_id::text`;
`total` = count of live (non-deleted) questions on the quiz. The client
never sees, and cannot influence, `quiz_answers` — see the staff-only
matrix above.

**Attempt-limit / staff-waiver behavior** (final version, migration 006 on
top of 003's course/quiz-liveness guard):
1. Caller must be authenticated (else `not authenticated`).
2. Quiz must exist and be non-deleted, and its course non-deleted (else
   `quiz not found` — "RPC rejects soft-deleted quiz" proves this fires
   even mid-quiz, before the attempt-limit check).
3. Caller must be enrolled OR be the course's instructor/admin (else
   `not enrolled in this course`).
4. `attempt_number > attempt_limit` is rejected with `attempt limit
   reached` **for enrolled students**; **course staff are exempt** — ADR-004's
   view-as-student self-testing waives the limit entirely for
   `is_course_instructor`. "staff attempt limit waived (3rd attempt on
   2-limit quiz)" proves an instructor's 3rd attempt on a 2-attempt quiz
   succeeds, while "attempt limit enforced" proves the student's is
   rejected on the same quiz.
5. Quiz must have ≥1 live question (else `quiz has no questions`).
6. Insert `(quiz_id, student_id, attempt_number = used+1, answers,
   score, total)`.

**Curl**:
```bash
curl -s -X POST "https://<project-ref>.supabase.co/rest/v1/rpc/submit_quiz_attempt" \
  -H "apikey: <anon-key>" -H "Authorization: Bearer <student-token>" \
  -H "Accept-Profile: lectern" -H "Content-Profile: lectern" \
  -H "Content-Type: application/json" \
  -d '{"p_quiz_id":"<quiz-id>","p_answers":{"<question-id>":"<option-id>"}}'
```

### `soft_delete(p_kind text, p_id uuid) → boolean`

The **only** path that sets `deleted_at` for any table — a direct
`UPDATE ... SET deleted_at = now()` is rejected by RLS even for the row's
own instructor/admin, because Postgres re-checks the SELECT policy against
the UPDATE's *new* row, and every SELECT policy in this schema excludes
`deleted_at IS NOT NULL` rows ("direct deleted_at PATCH blocked" — the
exact mechanism ADR-002 and migration 004's header document). There is
**no undelete RPC** — restore is console-only (`UPDATE ... SET deleted_at =
NULL` run as `service_role`/direct SQL), and the anti-resurrection `USING`
clauses block it in-app for every role, admin included ("even admin cannot
resurrect in-app").

**Valid `p_kind` values** (final state, migration 010's corrective — see
the note below): `course`, `lesson`, `lesson_attachment`, `assignment`,
`quiz`, `quiz_question`, `quiz_option`, `discussion_thread`,
`discussion_reply`, `course_resource`, `cohort`. Anything else raises
`unknown soft_delete kind: <kind>`.

**Return-value semantics are not uniform across kinds** — worth knowing
before you treat a `false`/error as interchangeable:
- Most content kinds (`lesson`, `lesson_attachment`, `assignment`, `quiz`,
  `quiz_question`, `discussion_thread`, `discussion_reply`,
  `course_resource`) **return `false` silently** on not-found / already-deleted
  / not-authorized — the authorization is folded into the `UPDATE ... WHERE`
  clause, so an unauthorized caller just matches zero rows
  ("student soft-delete rejected (no-op)": `r.body === false`, not a 4xx).
- `course` and `cohort` **raise an exception** (`only admins can delete a
  course` / `...a cohort`) for a non-admin caller — these two are gated by
  an explicit `IF NOT is_admin() THEN RAISE` before the update, not by the
  `WHERE` clause.
- `quiz_option` **raises** on either of two DB-enforced integrity
  invariants (migration 009), checked before the update:
  1. the option is the current correct answer (`quiz_answers.correct_option_id`)
     — `this option is the correct answer — pick a new correct answer first`
     ("soft-delete-quiz-option-refuses-correct-answer").
  2. the question would drop below 2 live options —
     `a question needs at least two answer choices`
     ("soft-delete-quiz-option-refuses-below-two").
  These are enforced in the RPC itself (callable directly by any course
  instructor), not just in the app's UI validation — deleting an
  instructor's own option that happens to be the answer key, or the
  second-to-last option, is refused regardless of caller.

**Course cascades**: soft-deleting a course hides its entire subtree
automatically — `is_course_instructor()`/`can_access_course()` both check
the parent course's `deleted_at`, so every child policy locks at once
without per-table cleanup ("subtree hidden with deleted course (assignment)"
/ "(threads)").

**Lesson for future edits, from migration 010's own header**: `soft_delete`
is defined by whichever migration `CREATE OR REPLACE`d it *last* — 009
silently dropped the `cohort` branch that 007 had added by recreating the
function from an earlier body, caught only when the e2e suite hit
`unknown soft_delete kind: cohort` minutes later. Diff against the latest
version when reasoning about this function, never the migration that
introduced it.

**Curl**:
```bash
curl -s -X POST "https://<project-ref>.supabase.co/rest/v1/rpc/soft_delete" \
  -H "apikey: <anon-key>" -H "Authorization: Bearer <instructor-token>" \
  -H "Accept-Profile: lectern" -H "Content-Profile: lectern" \
  -H "Content-Type: application/json" \
  -d '{"p_kind":"lesson","p_id":"<lesson-id>"}'
```

---

## 5. Storage

**Bucket**: `lectern` (private, 50 MB per-object limit — migration 002).
Path conventions are the single-source-of-truth exports in
`lib/storage-paths.ts`, which the RLS policies parse segment-by-segment —
change the shape of these paths and the storage policies below break with
them:

| Prefix | Shape | Builder |
|---|---|---|
| `materials/` | `materials/{courseId}/{lessonId}/{ts}-{filename}` | `materialPath()` |
| `resources/` | `resources/{courseId}/{ts}-{filename}` | `resourcePath()` |
| `submissions/` | `submissions/{courseId}/{assignmentId}/{studentId}/{ts}-{filename}` | `submissionPath()` |

A fourth prefix, `ingest/` (planned builder: `ingestPath(courseId, filename)`,
per ADR-007), is designed for the authoring-v2 import pipeline's file intake
but **does not exist yet** — `lib/storage-paths.ts` on this branch exports
only the three builders above, and ADR-007 is status DRAFT ("pending Phase 3
build"). Don't write client code against an `ingest/` path or its RLS policy
today; there isn't one.

`sanitizeFilename()` strips anything but `\w.-() ` and truncates to 128
chars before the timestamp prefix is applied — filenames are never used
raw in a storage key.

**Access** (mirrors the table policies, folder-segment–addressed):
- `materials/{courseId}/...` — SELECT: `can_read_course(courseId)`; INSERT: course instructor only.
- `resources/{courseId}/...` — SELECT: `can_read_course(courseId)`; INSERT: course instructor only.
- `submissions/{courseId}/{assignmentId}/{studentId}/...` — SELECT: the owning student or the course instructor; INSERT: the owning student, if enrolled **or** course staff (self-testing, ADR-004) — folder segment 4 must equal `auth.uid()`.

**No UPDATE or DELETE storage policy exists for any prefix** (migration
003 dropped both for `materials`/`submissions`; `resources` in migration
005 was born without them) — every upload path embeds `Date.now()`, so the
app never needs to overwrite, and there is no in-app file removal, ever
(ADR-002). A signed-URL-generation "download" is really just a scoped read
grant under the SELECT policy above — it does not create any new
permission.

**Browser-direct upload pattern** (what the app actually does —
`components/submission-form.tsx`, `components/file-upload.tsx`,
`components/resource-upload.tsx`; there is no server-side upload
proxy, since Vercel server actions have a request-body size limit the app
avoids entirely for files):

```ts
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET, submissionPath } from "@/lib/storage-paths";

const supabase = createClient(); // browser client, lectern-scoped
const path = submissionPath(courseId, assignmentId, studentId, file.name);
const { error } = await supabase.storage
  .from(STORAGE_BUCKET)
  .upload(path, file, { contentType: file.type || undefined });
// then a server action writes the metadata row (submissions.file_path = path)
```

**Signed-URL read pattern** (server-side, e.g.
`app/(app)/courses/[courseId]/lessons/[lessonId]/page.tsx`):
```ts
const { data } = await supabase.storage
  .from(STORAGE_BUCKET)
  .createSignedUrl(file.storage_path, 3600); // 1 hour, consistent across all 5 call sites
```

Note: the e2e suite never exercises Storage over raw HTTP (it only proves
the table-level metadata rows and RLS); the app's own code always goes
through the supabase-js client above, so treat the supabase-js form as
the grounded one and the equivalent `/storage/v1/object/...` REST calls as
inferred-but-untested by this doc's evidence base.

---

## 6. Worked examples (cookbook)

### Login → list my courses

**curl**:
```bash
TOKEN=$(curl -s -X POST "https://<project-ref>.supabase.co/auth/v1/token?grant_type=password" \
  -H "apikey: <anon-key>" -H "Content-Type: application/json" \
  -d '{"email":"lms-student-test@example.test","password":"ExampleSeminary-Test-2026"}' \
  | jq -r .access_token)

curl -s "https://<project-ref>.supabase.co/rest/v1/courses?select=id,title,status" \
  -H "apikey: <anon-key>" -H "Authorization: Bearer $TOKEN" \
  -H "Accept-Profile: lectern"
```

**supabase-js**:
```ts
import { createClient } from "@supabase/supabase-js";
const supabase = createClient(url, anonKey, { db: { schema: "lectern" } });
await supabase.auth.signInWithPassword({ email, password });
const { data } = await supabase.from("courses").select("id, title, status");
```

### Instructor creates course + lesson

```ts
const { data: course } = await supabase
  .from("courses")
  .insert({ title: "New Testament Survey", instructor_id: myUserId })
  .select()
  .single();

await supabase.from("lessons").insert({
  course_id: course.id,
  title: "Lesson 1: The Gospels",
  content_md: "# Overview\nRead **Mark 1–4**.",
  sort_order: 1,
  published_at: null, // draft — staff-only until explicitly published
});
```

### Instructor batch-adds quiz questions + answer keys

Mirrors `scripts/e2e-check.mjs`'s `addQuestionsBatch` fixture — insert the
question, then its options, then the answer-key row, per question:

```ts
const { data: quiz } = await supabase
  .from("quizzes")
  .insert({ course_id: courseId, title: "Gospels quiz", attempt_limit: 2 })
  .select().single();

const { data: question } = await supabase
  .from("quiz_questions")
  .insert({ quiz_id: quiz.id, prompt: "Earliest gospel?", sort_order: 1 })
  .select().single();

const { data: options } = await supabase.from("quiz_options").insert([
  { question_id: question.id, label: "Mark", sort_order: 0 },
  { question_id: question.id, label: "John", sort_order: 1 },
]).select();

const correct = options.find((o) => o.label === "Mark");
await supabase.from("quiz_answers").insert({
  question_id: question.id,
  correct_option_id: correct.id,
});
// Every question needs its own quiz_answers row, or submit_quiz_attempt
// silently scores it as never-matchable (see §7).
```

### Student submits a quiz attempt via RPC

```ts
const { data: attempt } = await supabase.rpc("submit_quiz_attempt", {
  p_quiz_id: quiz.id,
  p_answers: { [question.id]: correct.id },
});
// attempt.score / attempt.total; attempt_number auto-increments server-side
```

### Soft-delete + verify invisibility

```ts
const { data: ok } = await supabase.rpc("soft_delete", {
  p_kind: "lesson",
  p_id: lessonId,
});
// ok === true if deleted, false if not-found/already-deleted/unauthorized
const { data: gone } = await supabase.from("lessons").select().eq("id", lessonId);
// gone.length === 0 for every role, including the instructor who just deleted it
```

### Check a lesson's draft/visible state

```ts
const { data } = await supabase
  .from("lessons")
  .select("id, title, published_at")
  .eq("course_id", courseId);
// As a student: only rows with published_at !== null come back at all —
// a draft lesson simply isn't in the result set, full stop (no null field
// to check client-side; RLS already filtered it server-side).
```

---

## 7. Gotchas & guarantees

- **No hard deletes, ever, from the API.** Every DELETE policy on content
  tables was dropped in migration 003 and the `DELETE` grant revoked from
  `authenticated`; the sole survivor is `lesson_completions` (a student
  un-marking their own completion — non-destructive). Hard delete,
  restore, and storage cleanup are console-only (`service_role`/direct SQL)
  — see ADR-002. Don't build tooling that assumes a DELETE verb works
  anywhere else in this schema; it either 403s or, on
  `lesson_completions`, is the one legitimate case.
- **`content_md`-shaped columns are markdown + directives, not plain
  markdown** (ADR-006) — this covers `lessons.content_md`,
  `assignments.instructions_md`, `courses.description`, and
  `discussion_threads/replies.body_md` (all four render through the same
  `components/markdown.tsx`, per its imports in
  `app/(app)/courses/[courseId]/{page,assignments/[assignmentId]/page,discussions/[threadId]/page,lessons/[lessonId]/page}.tsx`).
  Directive forms (`lib/markdown-directives.ts`, `KNOWN_DIRECTIVES`):
  - `:::callout{type=...}` ... `:::`
  - `:::youtube{url=...}` — **must be closed** (`:::youtube{...}\n:::`); an
    unclosed container silently swallows the next block (ADR-006 fix F1).
  - `:::quizlet` ... `:::` — an ungraded in-lesson knowledge check; body is
    a bespoke DSL parsed only by app code, never by the markdown AST (fix
    F3) — never write quizlet content as a raw API mutation expecting
    markdown semantics inside it.
  - `:::columns` with `::col` separators.
  - Bare text directives (e.g. a scripture reference like `2 Timothy 2:14`)
    are preserved as literal source rather than swallowed (fix F2) —
    colons in prose are safe.
  - Storage image refs: `![alt](storage://materials/...)`, resolved to a
    signed URL at render time — don't write `https://` storage URLs
    directly into content expecting the same resolution.
  - Unknown directives are **dropped** from block form but **preserved**
    at the text-directive level (see `unknown-directive-preserved-as-source`
    / roundtrip checks) — don't assume writing an unrecognized `:::foo`
    block will render as anything.
- **Quiz content integrity depends on `quiz_answers` staying populated.**
  There's no server-side alert if a question has options but no
  `quiz_answers` row — `submit_quiz_attempt`'s scoring join simply never
  matches that question (it silently contributes 0 to `score` but still
  counts toward `total`). If you write questions/options via the API
  directly, always follow with the matching `quiz_answers` insert per
  question, or every attempt scores lower than the quiz author intended.
- **`sort_order` is a plain integer, app-managed, not unique-constrained.**
  Batch-reorders (`reorder-questions-batch-permutation` in the e2e suite)
  just PATCH each row's `sort_order` in a loop — there's no `ORDER BY`
  contract beyond "ascending `sort_order`, ties unspecified." New rows
  appended via `addQuestionsBatch`-style code should continue from
  `max(sort_order) + 1`, not restart at 0, to avoid collisions with
  existing rows.
- **`app/auth/confirm/route.ts` is the only HTTP route in this app** as of
  migration 011 / this branch — it's the email-confirmation-link callback,
  internal to the auth flow, not a public API endpoint. ADR-007 describes
  a second planned route (`app/api/ingest/fetch-url/route.ts`, for the
  authoring-v2 import pipeline) and a `course_excerpts` table, but **neither
  exists yet on this branch** — ADR-007 is status DRAFT, "pending Phase 3
  build." Don't document or integrate against endpoints that aren't built.
- **A `200` with `[]` usually means "invisible to you," not "doesn't
  exist."** RLS SELECT policies filter rows out entirely rather than
  returning a 403 — a soft-deleted row, another instructor's course
  content, a draft lesson to a student, or the (always-empty-to-students)
  `quiz_answers` table all come back as an empty array with `200 OK`. Only
  writes tend to surface as an explicit `4xx` (RLS `WITH CHECK` violations,
  or the handful of RPC `RAISE EXCEPTION`s in §4) — a `GET` telling you
  "no rows" is not evidence the row is absent from the database.

---

## 8. Versioning note

This document describes schema state as of **migration 011**
(`011_lectern_lesson_visibility.sql`) on branch `feat/authoring-v2`
(commit `77b4270` at time of writing). Regenerate/update it whenever a new
migration lands — in particular, re-diff every RPC and policy against its
*current* `CREATE OR REPLACE`/`DROP POLICY ... CREATE POLICY` state rather
than the migration that originally introduced it (see migration 010's own
post-mortem on this exact mistake, §4).
