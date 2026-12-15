# ADR-011 — Seminary applications (public magic-link → apply → admissions review)

**Status:** Accepted (2026-07-22; the owner approved the magic-link/authenticated
model + this schema/RLS shape before UI)

## Context

Example Seminary needs a way for **prospective students** to apply. Today the LMS
is 100% login-only (`proxy.ts` redirects unauthenticated users to `/login`), and
the entire security model — RLS, storage policies, ADR-002 soft-delete — assumes
*authenticated, approved* users. An application form is the LMS's first
prospective-facing surface, and it collects **sensitive PII** (DOB, address,
testimony, "have you ever been removed from a ministry position") plus **document
uploads** (High-School diploma / GED, optional transcripts).

the client specced the fields (personal info, church info, ministry-calling
checkboxes, testimony + a 300–500-word calling essay, education + required
diploma/GED upload, program-commitment + statement-of-faith agreements, character
& conduct Q&A, emergency contact, two references, e-signature). **The client forwarded
the spec to the professor**, so the exact field set is not yet frozen.

## Decision (migration 017)

**Submission model — magic-link, authenticated (NOT anonymous).**
An applicant enters their email on a public `/apply` page → we call
`signInWithOtp({ email, options: { data: { app_source: 'lectern' }, emailRedirectTo: …/auth/confirm?next=/apply/form } })`
→ the existing type-agnostic `app/auth/confirm/route.ts` verifies the magic-link
OTP (it already passes any `type` straight to `verifyOtp`) → the
`handle_new_user` trigger mints the usual `profiles` row (`role='student'`,
`status='pending'`) → applicant lands on the authenticated form. The form page is
gated **signed-in-only** (`supabase.auth.getUser()`), never `requireApproved`,
because an applicant is authenticated-but-pending. `full_name` is empty from a
magic-link signup; the form collects it and backfills `profiles.full_name` on
submit. **Fallback:** the existing password `signUp` already creates the pending
profile with `app_source`, so if OTP metadata ever proves fiddly we route a
pending-profile-with-no-application to the form instead.

**Schema — hybrid: typed core columns + a JSONB `answers` blob.**
`lectern.applications`:
- Typed columns for what admissions **filters / sorts / decides on**:
  `id`, `user_id` (FK `profiles`/`auth.users`), `status`
  (`draft|submitted|accepted|rejected`), `education_level`, `submitted_at`,
  `decided_at`, `decided_by`, `created_at`, `updated_at`, `deleted_at`.
- **`answers jsonb not null default '{}'`** for the churn-prone questionnaire
  (testimony, essay, ministry-calling array, references, character Q&A,
  agreement checkboxes, e-signature name/date, diploma storage path + metadata).
This deliberately departs from the app's column-per-field convention. Rationale:
the client's spec is not frozen (forwarded to the professor), and a JSONB blob absorbs
field add/rename/remove **without a migration + `types.ts` regen each time**.
Only the handful of fields admissions actually queries are promoted to columns.

**RLS — owner OR admin; instructors excluded.**
- `applications_select`: `user_id = auth.uid() OR lectern.is_admin()`.
  **Not** `is_staff()` — instructors must never see applicant PII. SELECT is
  intentionally **status-independent** (owner + admin can read the row in every
  status), which is what lets the status machine use plain gated UPDATEs.
- `applications_insert`: `with check (user_id = auth.uid() AND status = 'draft')`.
- `applications_update` (applicant): owner may edit **only while `draft`**
  (`using (user_id = auth.uid() AND status = 'draft' AND deleted_at is null)`);
  submitting (`draft → submitted`) is an owner UPDATE, still SELECT-able, so no
  RPC. Admin decisions (`submitted → accepted|rejected`) ride a separate
  admin-gated server action.
- **No `soft_delete`-RPC for the status machine** — because owner+admin keep
  SELECT across all statuses, the "can't UPDATE a row into a state you can't
  SELECT" gotcha does not apply here (it only bit soft-delete, whose SELECT
  requires `deleted_at is null`). Soft-delete still routes through the RPC.
- `revoke delete on applications from authenticated` (migration 001 default
  privileges grant it otherwise). No DELETE policy (ADR-002). Soft-delete via a
  new `application` branch in `lectern.soft_delete()` (admin-only).
- **Unique partial index** `(user_id) where deleted_at is null` — one active
  application per profile.

**Storage — new `applications/{userId}/{ts}-{file}` prefix, ownership-scoped.**
New `applicationDocPath(userId, filename)` in `lib/storage-paths.ts`. Storage
policies mirror `submissions` but authorize by **ownership, not enrollment**
(applicants aren't members): INSERT/SELECT `to authenticated` require
`(storage.foldername(name))[2] = auth.uid()::text`; admins also SELECT. No
update/delete storage policies (ADR-002). Reuses the browser→Storage direct
upload pattern (`submission-form.tsx`) — a pending applicant is authenticated, so
the upload works; a truly anonymous form could not upload at all.

**Accept — two-update admin action.**
Admin "Accept" sets `applications.status='accepted'` **and**
`profiles.status='approved'` (the applicant becomes an LMS student), mirroring
`setUserStatus` (admin.ts); the `protect_profile_fields` trigger already requires
admin for the profile flip. **Auto-enrollment into a cohort/term is out of scope
for v1** — a separate admin step.

**Notifications — in-app status only (no email).**
Follows ADR-010: no email provider is wired, and adding one is its own ADR. The
applicant sees pending/under-review/accepted/rejected via the existing
`/pending`-style status surface. E-signature = typed name + date + agreement
checkboxes stored in `answers` (not a signing integration).

**Discoverability.**
Only the `/apply` **email-entry** page is public (new `/apply` prefix in
`proxy.ts`); it is server-rendered → crawlable. Add `app/robots.ts` (allow `/`,
`/apply`; keep `/login`, `/pending`, `/reset-password` out of the index),
`app/sitemap.ts` (list `/`, `/apply`), and page `metadata`. The LMS is a
subdomain; seminary marketing lives on the church site (`example.edu`), which
links to `…/apply` — see the main-mb-site follow-up.

## Alternatives considered

- **Fully anonymous public form** — rejected: requires net-new anon-write RLS,
  anonymous file-upload handling (storage is `to authenticated` only; `anon`
  can't upload), and spam defenses (captcha/rate-limit/honeypot). Magic-link
  gives an authenticated identity for free and **is itself the spam gate**
  (must receive an email to submit), while reusing every existing rail.
- **Column-per-field wide table** — rejected while the spec is unfrozen: every
  the professor edit would be a migration + `types.ts` regen. Revisit promoting more
  JSONB keys to columns once the fields settle and reporting needs are known.
- **`soft_delete`-style RPC for status transitions** — rejected as unnecessary:
  the SELECT gotcha doesn't apply when owner+admin retain SELECT across all
  statuses. Plain gated UPDATEs suffice.
- **Decision/confirmation emails now** — deferred (ADR-010 precedent).
- **Auto-enroll accepted applicants** — deferred; keep Accept = approve only.

## Consequences

- New public surface: `/apply` (email entry) + authenticated `/apply/form`.
- New admin surface: `/admin/applications` (list + `[id]` detail/review),
  admissions **admin-only**; nav gains an Applications link.
- `lib/storage-paths.ts` gains `applicationDocPath` — the fourth upload rail;
  browser→Storage direct-upload pattern unchanged.
- `lib/actions/applications.ts` — `startApplication` (OTP), `submitApplication`
  (validate + upsert + backfill `full_name`), admin `setApplicationStatus`
  (+approve profile on accept).
- `soft_delete()` gains an `application` branch (COMPLETE body copied forward
  per the 013/015 lesson).
- First SEO artifacts in the app: `app/robots.ts`, `app/sitemap.ts`, `/apply`
  metadata.
- `types.ts` regenerated once after migration 017; thereafter form-field churn
  lands in `answers` with no schema change.

## Update 2026-12-03: everything optional, references dropped

the owner, verbatim: "Yeah it's asks way to much for not being accredited. It should
all be optional. Drop references also."

The full application had grown to about 67 fields over roughly nine phone
screens. The original decision above stands as history; this update changes the
rules it described.

- Every questionnaire field in `lib/applications-fields.ts` is optional, and so
  is the highest education level. The per-field `required` flag is gone from
  `FieldDef`, along with the "Required" label markers, the HTML `required`
  attributes and the client-side missing-field summary for them.
- Still required to submit: first name, last name, email, the agreement
  checkboxes (including the registration fee acknowledgment) and the e-signature.
  The diploma/GED upload stays deferrable, as before.
- The References section (pastoral and personal, eight fields) is removed from
  `APPLICATION_SECTIONS`. Old applications keep those answers in
  `applications.answers`; they are listed in `LEGACY_REFERENCE_FIELDS` and the
  admin review page shows them read-only when present. New applicants are never
  asked for them.
- No migration: `answers` is JSONB and `education_level` was already nullable.
- Admin review shows "Not provided" for any empty answer.

the owner then reviewed each field (2026-12-03) and changed the above where they
differ. Final rules:

- **Required to submit:** first name, last name, email, date of birth, address,
  city, state, ZIP, mobile phone, enrollment type, all six agreement checkboxes
  (including the registration fee acknowledgment) and the e-signature. The rule
  is `missingRequiredAnswers` / `requiredAnswersError` in
  `lib/applications-fields.ts`, shared by the form and every server submit path.
- **Optional:** everything else (preferred name, all Church Information, the seminary
  membership, ministry calling, testimony, salvation date, baptism, why the seminary,
  school name, graduation year, education level, Bible college, removed from
  ministry and its explanation, anything else, essay, diploma and transcript
  uploads, how you heard about us).
- **Emergency Contact removed.** the owner's note: "For in person only". Old stored
  answers (`LEGACY_EMERGENCY_FIELDS`) show read-only in admin review next to the
  old reference answers; new applicants are never asked.
- References stay removed.
