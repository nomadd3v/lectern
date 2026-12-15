# ADR-019 — Admin preview of visitor-facing pages

**Status:** Accepted (2026-08-09; the owner: signed-in admins get "trapped at the
magic links" and cannot see the bare pages they are publishing)

## Context

`/apply` branches on who is asking. A stranger gets the magic-link entry; a
signed-in applicant gets the questionnaire; anyone with an approved account gets
"you're already a member". That is correct for visitors and a dead end for
staff: an admin can never look at the page they are shipping without signing
out or opening a private window. The night before an open house, that is the
difference between checking the funnel and guessing at it.

A partial answer already existed — `?mc=edit` renders the visitor copy for the
managed-content editor — but it stacks two states at once, exists to edit text,
and never shows the application form itself.

## Decision

**`?preview=<state>` on `/apply`, admin only.** States: `entry`, `sent`,
`form`, `submitted`, `accepted`, `rejected`. A banner names the mode and links
the other states, so it cannot be mistaken for the admin's own account state.

**It is a render override and nothing else.** It grants no data access — RLS is
untouched, and the previewed outcome panels are given placeholder text rather
than another applicant's row. Non-admins are ignored entirely (the parameter
falls through to the ordinary visitor branch, so a stranger pasting the URL sees
exactly what they would have seen anyway).

**Ignored while viewing-as-student (ADR-004).** That mode exists to tell staff
the truth about a student's experience; letting a second override punch through
it would make both unreliable.

**The previewed form is inert.** `ApplicationForm` takes a `preview` prop that
disables the submit button and short-circuits the handler. Without it, an admin
inspecting the applicant view could file an application against their own
account — the exact class of accident previews are supposed to prevent.

**The outcome panels were extracted to `components/application-outcome.tsx`**
and are now rendered by both the real flow and the preview. A preview that
reimplements the page it previews will drift from it, and a drifted preview is
worse than none.

## Consequences

- Staff can inspect every visitor-facing state of the application funnel from a
  normal signed-in session, and reach it from a link on `/admin/applications`.
- Adding a state means adding it to `APPLY_PREVIEW_STATES`; the banner picks it
  up automatically.
- Only `/apply` is covered. The same helper generalizes to any page with
  visitor/member branching (`/`, `/pending`) if the need shows up — deliberately
  not built speculatively.
