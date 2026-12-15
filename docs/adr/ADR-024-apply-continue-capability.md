# ADR-024 — Continue the application in the same browser (signed draft capability)

**Status:** Proposed (2026-12-03). Security-sensitive: owner review required before merge.

## Context
Paid Facebook/Instagram ads land on `/apply`. The quick form (`quickStartApplication`) saves a draft for a
new account, emails a sign-in link and showed "check your inbox". Measured 2026-12-03: of 5 quick-form
submitters this week, 4 never opened the link; 82% of sessions are in the Facebook/Instagram in-app browser,
so the emailed link opens in a different app. The email wall is where leads die.

The wall was put in deliberately by the 2026-11-29 security audit (findings H1/M1/M2; the write-up itself is
not in this repo, the rule is recorded in the comment above `quickStartApplication` and migration 042):
typing an email proves nothing about owning it, so the form must never give a visitor access to an existing
account or to anything belonging to the real owner of that email, and must not reveal whether an email has an
account. Rate limits on the anonymous write (M2, migration 042) and the honeypot stay.

## Decision
After the quick form, the same browser gets a **capability**, not a session.

- `lib/apply-capability.ts`: an httpOnly, `secure`, `sameSite=lax`, `path=/apply` cookie `ign_apply_cap`, 2 hour
  expiry, HMAC-SHA256 signed (secret `APPLY_CAPABILITY_SECRET`, falling back to `SUPABASE_SERVICE_ROLE_KEY`, both
  already server-only). Payload: application id, tenant id, expiry, and the name/email/phone the visitor typed a
  moment ago (used only to prefill; never read back from the database).
- Two server actions in `lib/actions/applications.ts`, the only things it opens:
  `saveApplicationDraftByCapability` (autosave) and `submitApplicationByCapability` (submit). They use the service
  role, validate with the same zod schemas as the session path, and on every call check: signature, expiry, same
  tenant as the host, row found by application id AND `tenant_id`, `deleted_at is null`, `status = 'draft'`, and the
  owning auth user's `email_confirmed_at`/`confirmed_at`/`last_sign_in_at` all still null. Writes repeat the
  `tenant_id` and `status = 'draft'` predicates. The email on the application is not editable through it, and
  file uploads are refused (Storage needs a session). Per-application rate limits (600 saves/h, 10 submits/h).
- **No session is created, no RLS policy or grant changes, no migration.** The capability never reaches the LMS,
  any other row, or anything after the owner signs in.
- The sign-in email is still sent in every case. When the real owner opens it, `email_confirmed_at` is set and the
  capability stops working from that moment; the owner then owns the draft through the normal session path.

### Existing accounts (no enumeration)
"Continues to the form" vs "check your inbox" would itself be an oracle. So an email that already has an account
(`createUser` says `email_exists`) gets a **decoy capability**: same cookie name, same shape and size, pointing at
a random uuid that matches no row. The visitor lands on the same full form with the same copy and the same
"link emailed" line. The page decides what to render from the signature only (no database read). The capability
actions accept a decoy's autosaves and submit and **write nothing**, answering exactly like a real one
(`ok:true`; submit redirects to the same `/apply?submitted=1`). The same silent no-op covers a real capability
whose draft was submitted, deleted, or whose owner has since signed in, so the response never says "the owner
signed in". The browser keeps a copy in `sessionStorage` so a reload restores it the same way for both. No
browser Pixel `eid` is put in the redirect (a real and a decoy submit must be identical); the server-side CAPI
Lead still fires for real submits.

## How each audit finding is still met
- **H1 (typed email must not grant access to an existing account / its data):** an existing account only ever
  receives a decoy that touches nothing; no read of stored data is ever returned to a capability holder (prefill
  is from the cookie, i.e. what they typed). A brand-new account has nothing in it but what this visitor typed.
- **M1 (no session from an unverified email):** no Supabase session is created. A session still starts only when
  the owner opens the emailed link.
- **M2 (anonymous write abuse):** per-IP, per-email and per-tenant limits on the quick form unchanged
  (fail-closed), honeypot unchanged, plus per-application limits on the new actions.
- **No account enumeration:** see above.

## Residual risks (honest)
1. **A stranger can type someone else's brand-new email and fill in or submit junk under it.** That was already
   possible up to the draft; now submit is possible too (and sends the owner an "application received"/"documents
   needed" email and notifies admissions). Bounded by the per-email (3/h) and per-IP limits and by the owner
   being told by the sign-in email. When the owner signs in they see the stranger's content as their draft (or as
   "submitted"). Mitigation if abused: staff soft-delete/withdraw; consider showing a "review this" banner.
2. **Returning applicants who retype an existing email lose what they type** (decoy writes are discarded; they
   are told a sign-in link was emailed). This is the price of not being an oracle, and it hits the abandoned-lead
   group (same email retried). Option for later: treat an existing account that is still unconfirmed with a draft
   as writable, which needs a stored-data lookup and care that nothing is read back.
3. **Residual side channels:** response time (a real create does more work than a decoy) and email delivery to the
   owner. Not removed; same class as the previous behaviour.
4. **An applicant whose owner-confirm happens in another browser** mid-form sees "saved" while writes stop. Rare;
   the link-opened session then shows the DB draft (up to the last save).
5. The cookie is a bearer token for 2 hours; theft needs control of the visitor's browser (httpOnly, lax).
6. **Documents** cannot be uploaded in capability mode; they are deferrable and the follow-up email/`/apply` after
   sign-in handles them.

## Rejected
- A real Supabase session for an unverified email (violates H1/M1: anyone typing an existing email would be signed
  in to that account).
- Reading stored drafts back to capability holders (would expose an unconfirmed owner's typing to whoever typed
  their email).

## Tests
`lib/actions/applications.capability.test.ts`: new-email capability, only-own-draft (A vs B), tenant isolation,
decoy for existing accounts (nothing written, same response), dies on confirm / sign-in / non-draft / soft-delete /
expiry, tampered/missing/foreign-secret cookies, rate limits, honeypot.

## Deploy
No migration. Optional env `APPLY_CAPABILITY_SECRET` (else the service-role key signs). Changing it invalidates
live capabilities (visitors fall back to the emailed link).

## Update 2026-12-03 — existing accounts: plain message, no decoy (the owner)
**Supersedes** the "Existing accounts (no enumeration)" decoy design and residual risk 2 above. Decision (the owner,
approving the coordinator's recommendation): an email that already has an account gets **no capability, no form and
no decoy**. The visitor lands on `/apply?started=1&existing=1`, a plain screen: "We emailed you a link to pick up
where you left off. Open it on this device to continue your application." The sign-in email is still sent and
nothing is written.

- **Accepted trade-off:** this reveals that an email has an account (new emails get the form, existing ones get
  this screen). the owner judged that better than silently discarding a whole typed application. The bound on
  enumeration is the unchanged per-IP (10/h), per-email (3/h) and per-tenant limits, plus the honeypot. It still
  reveals nothing about the account's contents and grants no access.
- **No false "saved":** a capability that stops being writable (expired, owner signed in through the link,
  application no longer a draft, deleted, other tenant, tampered or missing cookie) now answers explicitly.
  Autosave returns `{ ok:false, ended:true }`; submit returns the error "This session has ended. Open the link we
  emailed you to continue. Your answers on this screen are kept on this device until then." The form shows it
  and keeps its `sessionStorage` copy. A signed-in `/apply` load still shows the server-saved draft; the
  capability never reads stored data back.
- **Pixel dedupe restored:** the capability submit redirects to `/apply?submitted=1&eid=<id>` like the signed-in path,
  so the browser Lead event dedupes with the server-side one.
- **Honeypot** unchanged (silent redirect, no account, no cookie).
- Residual risk 2 (returning applicants losing typed data) is gone; the timing channel (residual risk 3) matters
  less, since existence is now disclosed on purpose.
