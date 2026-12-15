# Business Rules — lectern

Plain-English rules the implementation must enforce. RLS + server actions are
the enforcement points; UI hiding alone never satisfies a rule.

## Accounts & roles
1. Anyone may sign up, but nobody sees seminary content until an admin approves
   their account. New accounts are `pending` students.
2. Only admins can change a user's **role** — including their own row (no
   self-promotion; enforced by trigger). **Approval status** of STUDENTS may
   also be changed by instructors (028): staff work the student roster
   (approve/reject/revoke); staff rows remain admin-managed.
2a. **Archive, not delete** (050): an admin can archive a user (`archive_profile`
   RPC, admin-only, own-tenant only, never yourself). Archiving sets
   `archived_at`/`archived_by` AND status `rejected`, so access ends and the
   person leaves every approved-only roster and recipient list; `requireApproved`
   also refuses any profile with `archived_at`. Restore (`restore_profile`)
   clears the archive flag only, status stays `rejected` until staff re-approve.
   Nothing is deleted: enrolments, payments, grades and certificates are kept.
   Direct writes to the archive columns are refused by `protect_profile_fields`.
2b. **Contact details are staff + self only** (060/061, the owner 2026-12-10: "Hide
   from non-staff"). A `profiles` row (so its email) is readable by the user
   themself, admins (all), and instructors (approved profiles + students in any
   status). Students see other people only through `member_directory` (id,
   full_name, avatar_url, role; own tenant, approved members); a name that
   contains '@' (signups that gave no name store their email there) is NULL
   for non-staff (062). Student-facing
   name embeds use `profiles:member_directory!<fk>(full_name)`; never embed
   `profiles` for another person on a page a student can reach.
3. Roles: **admin** (everything), **instructor** (create/manage own courses,
   grade, moderate, work admissions), **student** (consume enrolled published
   courses, submit, discuss).

## Applications & admissions
0. Admissions is a **whole-staff** duty (the owner, 2026-08-13; migration 027 —
   reverses the original instructor-PII wall): admins AND instructors review
   applications, decide, chase documents, and soft-delete. Accepting flips the
   applicant's profile to approved via the `decide_application` RPC; role
   changes remain admin-only.
A. A missing document never blocks an application. Since 2026-12-03 (the owner
   reviewed every field) the ONLY things required to submit are first name, last
   name, email, date of birth, address, city, state, ZIP, mobile phone,
   enrollment type, the agreement checkboxes and the e-signature (rule in
   `missingRequiredAnswers`, `lib/applications-fields.ts`); everything else,
   including the education level, is optional. References and emergency contact
   are no longer asked at all. Anything an applicant must go and retrieve —
   currently the High School Diploma / GED — is **deferrable**: they apply,
   admissions reviews, and only **enrollment in classes** is gated on it.
B. Submitting with a deferrable document outstanding sends the applicant a
   follow-up email automatically, in place of (not in addition to) the ordinary
   "we received it" confirmation.
C. Admissions can re-send that request manually with a note, for the case the
   automatic email cannot cover: a file that arrived but is the wrong document
   or is unreadable.

## Courses & enrollment
4. Students see only **published** courses they are **actively enrolled** in.
   Instructors see their own courses in any status; admins see all.
5. Enrollment is done by the course instructor or an admin — students cannot
   self-enroll.
6. In-app deletion is always **soft** (`deleted_at`): the item and everything
   under it disappear from the LMS for every role. No app-authenticated role —
   including admin — can hard-delete rows or storage files, resurrect deleted
   rows, or overwrite uploaded files; hard deletion, restore, and storage
   cleanup are console-only (service role / SQL). This bounds the damage a
   compromised staff account can do (vandalism protection, ADR-002).
7. Deleting a whole course is admin-only (trigger-enforced); instructors may
   soft-delete items within their own courses. Taking a course offline without
   deleting it uses the course status (draft/archived).

## Lessons & materials
8. Lesson content, attachments, and links are visible only to enrolled students
   and course staff. File downloads use short-lived signed URLs. Class video
   (Cloudflare Stream) plays only through a short-lived per-viewer token minted
   after the enrollment check, plus the course-fee check when `VIDEO_PAY_GATE=on`
   (ADR-025).
9. Students mark their own lessons complete (and may un-mark). Completion is
   per-student per-lesson.

## Assignments & grading
10. One submission per student per assignment; students may revise it **until
    it is graded**, after which it is locked.
11. Only course staff can grade (score + written feedback). Students see only
    their own submission and grade; staff see all for their course.
12. Late submissions are allowed (due date is displayed, not enforced) — an
    seminary handles lateness pastorally, not mechanically.

## Quizzes
13. Correct answers are never readable by students — not before, during, or
    after an attempt (v1 shows score, not per-question corrections).
14. A student gets at most `attempt_limit` attempts; the score is computed
    server-side. Best score counts toward the gradebook.
15. Quiz attempts cannot be inserted, altered, or deleted by students.

## Discussions
16. Any course member may create threads and replies in that course. Authors
    may edit their own posts and soft-delete them (rule 6); course staff may
    moderate (edit/soft-delete/pin) any.

## Gradebook
17. Assignment grades are points out of `points_possible`; quiz grades are best
    attempt percentage. Soft-deleted assignments and quizzes drop out of the
    grade automatically (they are invisible to the queries that compute it).
18. A course with **no grade categories** grades exactly as it always has:
    course grade = simple average of graded items' percentages. Ungraded work
    is omitted, never counted as zero.
19. A course **with** grade categories (ADR-017) grades by weight. Each course
    owns its own ordered categories with percentage weights; every assignment,
    quiz, and manual item belongs to at most one. A category's score is the
    average of its graded items; the course grade is the weighted sum,
    **renormalized over the categories that actually contain graded work** —
    so a Final Exam that has not happened yet does not drag the running grade
    down. Items in no category are shown but never counted.
20. **Manual grade items** (participation, a live presentation) have no
    student-facing submission. Only course staff may enter or change their
    scores, and they do so from the gradebook grid. Clearing a score returns
    the item to ungraded; a manual grade is never deleted.
21. Letter grades come from **one** staff-editable (028; was admin-only) cutoff table
    (`grade_scale_bands`, `/admin/grade-scale`), applied identically on the
    gradebook, student grade pages, transcripts, and certificates. Cutoffs are
    inclusive floors. No screen may carry its own scale.

## Tuition & billing
22. **Pricing (tiers and instalments, 2026-12-08; supersedes the $240 + $99
    model of 2026-11-05).** Per course: **Live $280** in full or **4 x $75**
    ($300); **Recorded $175** in full or **4 x $50** ($200). Each instalment
    unlocks the next four weeks of lessons. There is no registration fee, no
    audit tier and no annual or prepay figure. Every fee is **non-refundable**,
    including instalments already paid; early payoff at the remaining
    instalment amounts is allowed, with a non-refundable warning before any
    payment. Instalment rows carry an admin fee ($5 on either tier per
    instalment; 0 for pay-in-full). Live joiners: the cut-off is the end of
    week 6 from `courses.starts_on` (null = no cut-off, no proration). With
    fewer than 4 classes released the normal $75 schedule applies; at 4 or more
    released the first instalment is prorated at $17.50/week in full or
    $18.75/week on instalments, no half weeks. Legacy paid rows (plan null)
    keep full access; old payment rows are never deleted or rewritten. Courses
    are 16 weeks, one two-hour live class a week, every class recorded.
    Grading: open-book midterm 30%, open-book final 40%, participation and
    absorption 30% (instructor-given), 70% to pass. The payment lock only
    applies to enrolments that have a tier or instalment rows, and the
    `billing_enabled` switch on the course.
23. **Classifications are an office decision, not a student's claim.** An admin
    sets a student's classification in `student_billing` on `/admin/payments`.
    A student with no row is `standard`, so a missing record can only
    overcharge, never undercharge. Waived and scholarship handling stays an
    admin-recorded matter; the application's audit/member answers are intake
    only and never set a price.
24. **Classifications are confidential.** `student_billing` SELECT is
    own-row-or-**admin**, deliberately not `is_staff()`; a student sees only
    their own. The billing page showing a student their own price is a
    consequence of this, not a second gate.
25. **A certificate is issued per course, on completing and passing it.**
    `enrollments.completed_at` is stamped by an instructor from the roster;
    certificates and transcripts key on it. Passing means meeting the course's
    pass standard (the grade scale; a numeric threshold is planned in the
    online-first spike, item 1.5).
26. **Typing an email proves nothing about owning it (ADR-024, audit 2026-11-29 H1/M1/M2).** The quick
    apply form never creates a session. A visitor with a brand-new email may continue and submit ONLY the
    one draft their own request just created, through a short-lived httpOnly signed capability, writes
    checked server-side by application id AND tenant id, only while the application is a draft and the
    account's email is unconfirmed and has never signed in. It ends the moment the real owner opens the
    emailed link or after 2 hours, and then says so ("This session has ended"), never "saved". An email that
    already has an account gets no capability and no form, only "we emailed you a link"; that this reveals
    the account exists is accepted, bounded by the rate limits and honeypot. The
    sign-in email always goes out.

27. **Pipeline stages are derived, and the contact log is append-only (ADR-026, migration 051).** A
    person's stage on `/admin/pipeline` is computed on every load from info requests, applications,
    profiles, enrollments and payments (never stored), one row per lower-cased email. Refunded and
    soft-deleted payments never count as paid. Only admins read or write `pipeline_events`; rows are
    never updated or deleted (a wrong entry is corrected by a newer one). An apply-link email goes only
    to someone who already has an account (stage Started), at most one per address per 12 hours;
    info-only leads are contacted by hand (call, text, mailto, copy link). Archiving a person with a
    profile is the existing `archive_profile`; archiving one without a profile is a `lead_archived`
    event, which hides them but does NOT stop the weekly drip.

28. **Fillable worksheets (migration 058).** A generated worksheet is stored as a student-safe form
    (`assignments.worksheet_form`, no answers) plus a staff-only machine key
    (`assignment_answer_keys.key_json`, same RLS as the markdown key; students have no read path). A
    student's draft is one `worksheet_responses` row per worksheet. The owner reads and writes it until
    the submission is graded, then it is locked. Course instructors and admins read drafts ALWAYS, not
    only after submit (the student is told so); staff have no write path and nobody can delete. The
    client writes only `answers`: `result`, `submitted_at` and `attempt` are written by
    `submit_worksheet` / `restart_worksheet` (security definer). Submitting builds the readable answers
    server-side from the saved draft, auto-checks the objective items (blanks, matching, sequencing,
    true/false, circle, scramble) against `key_json`, upserts the normal submission (never setting
    `score`, so grading is untouched) and returns right/wrong counts, never the key. Open-ended items
    are always the instructor's. A student may "Try again" until graded: that clears the draft and
    starts attempt N+1. Answers are stored by STABLE item and option ids; the on-screen order of
    matching, sequencing, circle choices, true/false and word banks is reshuffled from
    (student, worksheet, attempt), so no two attempts look alike and grading never depends on screen
    position. The printable version keeps the canonical order. Drawings upload to Storage only on an
    explicit "Save drawing" (storage has no overwrite or delete). Worksheets created before 058 have no
    form and keep the printable markdown path.

## Tenancy (039)
T1. Every row belongs to exactly one tenant (`tenant_id`); a profile belongs to exactly one
    tenant. A user can never read or write another tenant's rows, call any RPC against them, or
    reference them from a row of their own tenant (composite FKs). Roles are per tenant: an admin
    of tenant A is nobody in tenant B.
T2. The tenant is the one named by the user's profile, never by the URL or a header (the
    `x-tenant-slug` header only serves anonymous visitors and profile-less users). The app
    additionally refuses to render a profile under a different tenant's host (`/wrong-tenant`).
T3. Isolation is a RESTRICTIVE `tenant_isolation` policy on every table plus explicit tenant
    predicates inside every security-definer function. Verified by
    `scripts/checks/tenancy-isolation.sh` (run it after ANY migration touching policies, RPCs
    or tables). A new table gets `tenant_id` (default `lectern.default_tenant_id()`), the
    policy, and composite FKs to its parents.
