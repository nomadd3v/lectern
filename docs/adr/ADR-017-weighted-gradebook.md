# ADR-017 — Weighted grade categories, manual grade items, and letter grades

**Status:** Accepted (2026-08-09)
**Migration:** `supabase/migrations/023_lectern_weighted_gradebook.sql`
**Supersedes:** the "weighting is a future feature" clause of
`docs/business-rules/lms-rules.md` rule 17 (ADR-001's v1 gradebook).

## Context

Prof. Rivera's Year 1 seminary gradebook workbook grades by weighted category,
and every course sets its own scheme. Real examples from the workbook:

| Course | Categories |
|---|---|
| Hermeneutics | Participation 10 · Reading Quizzes 20 · Exegesis Paper 20 · Midterm Exam 20 · Final Exam 30 |
| OT Survey / NT Survey / Church History | Participation 10 · Reading Quizzes 20 · Research Paper 20 · Midterm Exam 20 · Final Exam 30 |
| Homiletics | Participation 10 · Sermon Outlines 20 · Sermon Presentation 1 20 · Sermon Presentation 2 20 · Final Sermon 30 |

The v1 LMS computed a course grade as the flat unweighted average of every
graded item (`lib/grades.ts` `courseAverage`), reported a bare percentage with
no letter, and had no way to grade work with nothing to submit — which makes
the 10% Participation category, present in every one of the professor's courses,
impossible to represent at all.

Three requirements follow, and one non-requirement:

1. Per-course weighted categories (not a global list).
2. A grade-item kind an instructor scores directly, with no student submission.
3. One editable letter-grade cutoff table used by every surface that renders a
   grade.
4. **Not now:** a program/year cumulative roll-up across courses. Explicitly
   deferred — see Follow-up.

## Decision

### Schema (migration 023)

| Table / column | Purpose |
|---|---|
| `grade_categories` | `(course_id, name, weight, sort_order, deleted_at)`. Per-course. `weight` is percentage **points** (10 = 10%) because that is how instructors state it. |
| `assignments.category_id`, `quizzes.category_id` | Nullable FK. An item belongs to **at most one** category. |
| `manual_grade_items` | `(course_id, category_id, title, points_possible, sort_order, deleted_at)`. Points-based like an assignment, but with **no student-facing submission surface at all**. |
| `manual_grades` | `(item_id, student_id, score, feedback, graded_by, graded_at)`, unique on `(item_id, student_id)`. `score` is **nullable**: null = not graded / cleared. |
| `grade_scale_bands` | `(min_pct, letter, deleted_at)`. One global table, seeded with 94 A · 90 A- · 87 B+ · 84 B · 80 B- · 77 C+ · 74 C · 70 C- · 0 F. `min_pct` is an inclusive floor. |

The 100% total is deliberately **not** a database constraint. An instructor
setting a scheme up must be able to save a partial one, and the
renormalization rule below makes a non-100 total mathematically harmless. The
UI warns instead (course Weighting tab and the gradebook header).

### RLS

- `grade_categories`, `manual_grade_items` — SELECT `can_read_course()` (008's
  alumni-inclusive read helper: students see their own weighting and their
  participation score, and keep seeing them after the course is archived);
  INSERT/UPDATE `is_course_instructor()`; UPDATE carries 007's
  anti-resurrection `USING (deleted_at is null)`.
- `manual_grades` — SELECT own row or course staff (mirrors `submissions`);
  INSERT/UPDATE course staff only. There is deliberately **no student write
  path**: a manual item has no submission.
- `grade_scale_bands` — SELECT `is_member()` (any approved role — students see
  their own letter); INSERT/UPDATE `is_admin()`.

All role checks route through the security-definer helpers, per the
profiles-recursion gotcha.

### DELETE posture (ADR-002 — decided per table, as required)

| Table | Posture |
|---|---|
| `grade_categories` | Soft delete via `soft_delete('grade_category', id)` (course staff). DELETE grant revoked from `authenticated, anon`; no DELETE policy. Member items keep their scores and simply become uncategorized. |
| `manual_grade_items` | Soft delete via `soft_delete('manual_grade_item', id)` (course staff). Same revoke. Entered scores survive in the database but stop counting, because the item is invisible to the queries. |
| `manual_grades` | **Never deleted, not even softly.** Clearing a mistaken participation score is `score = null` — a normal UPDATE the instructor is already authorized for. There is therefore no delete path to authorize, no `deleted_at` column, and no RPC branch. DELETE grant revoked anyway. |
| `grade_scale_bands` | Soft delete via `soft_delete('grade_scale_band', id)`, **admin-only**, and guarded: the RPC refuses if fewer than two live bands would remain, so a grade can never fail to find a letter. Same revoke. |

Every `deleted_at` column here is subject to the earned gotcha — a row set
`deleted_at` becomes invisible to its own SELECT policy, so the UPDATE would
fail with "new row violates row-level security". That is exactly why the three
soft deletes are RPC branches and never a direct `.update()`.
Migration 023 re-declares `soft_delete()` by copying 017's complete body and
appending the three new branches (the standing lesson from 010/013/015/017:
`soft_delete()` is whatever migration replaced it last).

### The math (`lib/grades.ts`, pure and shared)

`courseGrade(items, categories)` is the single entry point. Gradebook,
`/grades`, `/courses/[id]/grades`, transcripts, and certificates all call it,
so they cannot disagree.

- **Category score** = the average of that category's graded items'
  percentages — the same "average of graded items" rule as before, just
  scoped. Quizzes still count by **best attempt**; ungraded items are omitted,
  not zeroed.
- **Renormalization.** Only categories that have *both* a graded item *and* a
  non-zero weight take part, and their weights are rescaled to sum to 1:

  `grade = Σ(wᵢ · pctᵢ) / Σ(wᵢ)` over the participating categories.

  Without this, a course whose 30%-weighted Final Exam has not happened yet
  would report a grade 30 points below what the student has actually earned.
  Renormalizing means "the grade so far, on the work graded so far" — the same
  spirit as v1's "ungraded items are ignored, not counted as zero".
- **Uncategorized items.** Once a course has categories, an item with no
  category (or one whose category was soft-deleted) lands in a synthetic
  `UNCATEGORIZED_ID` bucket. It is **rendered** — students see the score, the
  Weighting tab counts them and warns — but it contributes **nothing** to the
  course grade, because the weights are the syllabus's and an unfiled item has
  no weight to claim. Making it silently join some default bucket would be a
  grade that no one can reconcile against the syllabus.

### Backward compatibility (the load-bearing rule)

`courseGrade(items, [])` **is** `courseAverage(items)` — the same function,
called directly, not a re-derivation. A course with zero live
`grade_categories` rows therefore keeps the exact v1 flat unweighted average.
Every column added by 023 is nullable or defaulted, and no existing row is
rewritten. **No existing course's grade changes by a single point.** The
weighted path only switches on when an instructor deliberately creates a
category. This is asserted in the code by the early return at the top of
`courseGrade`, and it is the one behaviour to re-check before touching that
function.

### Letter grades

Stored once in `grade_scale_bands`, read through `lib/grade-scale.ts`
(`getGradeScale()`, request-cached), applied through `letterFor()` /
`fmtGrade()`. No component hardcodes a cutoff. `DEFAULT_GRADE_SCALE` in
`lib/grades.ts` is the pure-code fallback for an empty/unreadable table and is
identical to the seed. `letterFor` rounds the percentage to a whole number
*before* banding, so the letter always agrees with the number `fmtPct` prints
beside it (an 89.6% renders "90%" and must read A-, not B+).

## Consequences

- Instructors get a per-course **Weighting** tab
  (`/courses/[courseId]/manage/categories`): category CRUD with a live
  "weights total N%" check, manual-item CRUD, and a filing table that assigns
  every assignment/quiz/manual item to a category.
- The gradebook grows per-category score columns, a letter column, and inline
  number inputs for manual items — that grid *is* the participation grading
  surface.
- Admins get `/admin/grade-scale`.
- `lib/gradebook-db.ts` is a **temporary** typed shim: migration 023 has not
  been applied to `<project-ref>` yet (no Supabase credentials were
  available in the authoring environment), so `lib/supabase/types.ts` — which
  is generated CLI output and must never be hand-edited — does not know 023's
  tables. Every access to 023's surface funnels through `gradebookClient()`.
  **After applying 023 and running `supabase gen types typescript`, delete
  `lib/gradebook-db.ts` and repoint its callers at `createClient()`:**
  `lib/gradebook.ts`, `lib/grade-scale.ts`, `lib/student-grades.ts`,
  `lib/actions/grade-categories.ts`, `lib/actions/grade-scale.ts`, and
  `app/(app)/courses/[courseId]/manage/gradebook/page.tsx`. The cast is safe at
  runtime — same cookie-bound, `lectern`-scoped client, same RLS.

## Follow-up (deliberately not built)

- **Program / year cumulative roll-up** — an across-courses GPA or seminary
  average. Out of scope for this pass by explicit instruction. It needs its
  own decisions first (credit hours? which enrollments count? does a dropped
  course appear?) and would sit naturally on `/transcripts`.
- Rubrics and weighted grading *within* an assignment, and essay/free-response
  quiz questions (the professor's other feedback) remain unbuilt.
- Drop-lowest-score and extra-credit rules inside a category.
