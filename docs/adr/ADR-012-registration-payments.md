# ADR-012 — Registration payments ($99 fee) via PayArc hosted checkout

**Status:** Proposed (2026-07-22) — pending the owner's approval + the church PayArc
merchant. Design validated by the 2026-07-22 hosted-fields spike. **Tokenization
is no longer blocked** as of 2026-07-28 — see "Update (2026-08-07)" below; the
PayArc-gateway blocker recorded in the 2026-07-22 sections is historical.

## Context

Payment was deliberately deferred from the application (ADR-011 collects only an
acknowledgment). This ADR adds the actual checkout — the `/billing` surface,
currently a `ComingSoon` stub.

**Pricing (the owner, 2026-07-22) — this is the IN-PERSON program price sheet;
online courses are not open yet, so online / per-course billing is out of scope
for v1.** USD:
- **Registration fee: $99** (the client; overrides the price-sheet's $100), one-time,
  annual.
- Tuition **plans** (student picks one):
  - `monthly_1yr` — $100/mo × 12 = $1,200 · `monthly_3yr` — $100/mo × 36 = $3,600
    → **recurring → PayArc subscription** (`createPlan`/`createSubscription`).
  - `prepay_1yr` $1,140 (5% off $1,200) · `prepay_2yr` $2,220 (7.5% off $2,400) ·
    `prepay_3yr` $3,240 (10% off $3,600) → **one-time charge**.
- `per_course` $240 and any online-specific pricing — **deferred** (online not open).

The whole price sheet is stored as editable data (`lib/pricing.ts`), like the
application field-defs, so figures change in one file.

**PayArc status (2026-07-22) — SUPERSEDED, see Update (2026-08-07):** PayArc
reported the tokenization-gateway config fixed on Jul 8 (support ticket, for
direct `/v1/tokens`), but our live spike Jul 22 **still 403s on hosted-fields
`tokenizecustomercards`** — so embedded fields remain blocked in practice;
**hosted checkout is the working rail.**

**Spike finding (2026-07-22) — SUPERSEDED, see Update (2026-08-07):** PayArc
**embedded/hosted card fields** are blocked
— `get-iframe` returns 200 but `tokenizecustomercards` returns `403` for every
card, because the sandbox merchant's **CNP/e-commerce tokenization gateway isn't
routed/enabled** (processor support ticket; sandbox finding, where
direct `/v1/tokens` also 409s for all cards). **Hosted checkout works** on the
same merchant (`createOrder → payment_form_url`, verified). So embedded fields are
NOT viable now.

## Decision

**Rail: PayArc hosted-checkout redirect** (swap to embedded fields later, once
PayArc enables the CNP gateway — the client-side recipe is already proven).

**Flow:**
1. An approved student on `/billing` clicks "Pay $99 registration."
2. **Server action** creates a PayArc order with the **merchant key** (server-side
   only): `createOrder({ amount: 9900, currency: "usd" })` → `{ id,
   payment_form_url }`. We persist a `registration_payments` row (`status
   'pending'`, `payarc_order_id`).
3. Redirect the browser to `payment_form_url` — **PayArc hosts the card form and
   owns PCI** (SAQ-A; no PAN ever touches our page or server).
4. On return / webhook, **confirm by authenticated re-fetch** of the order/charge
   from PayArc (the merchant key) — mark the row `paid` only when PayArc itself
   reports paid.

**Trust model — do NOT trust the webhook body.** PayArc sends **no HMAC/signature
and no signing secret** (verified; processor sandbox finding). The webhook (and
the browser return) are only *triggers*; the source of truth is an authenticated
`getOrder`/`getOrderCharge` re-fetch. Webhook endpoint is further defended by a
**secret in the URL path**. This mirrors the processor sandbox posture.

**Schema — `registration_payments` (migration 018):** `id`, `student_id` FK
`profiles`, `amount_cents int` (9900), `currency`, `status`
(`pending|paid|failed|refunded`), `payarc_order_id`, `payarc_charge_id`,
`period` (e.g. `'2026'` academic year — one paid registration per student per
period), `paid_at`, `created_at`, `updated_at`, `deleted_at`. RLS: SELECT owner OR
`is_admin()` (NOT `is_staff` — money data); INSERT/UPDATE only via server actions
(the row is created server-side alongside the order); `revoke delete`; soft-delete
branch; unique partial index (one non-failed/active payment per student per
period). Status transitions are server-action-only (definer not needed — SELECT is
status-independent, per the ADR-011 lesson).

**Credentials / merchant.** `PAYARC_MERCHANT_KEY` (secret) lives **only** in the
Vercel server env — never `NEXT_PUBLIC_*`, never the browser. Dev/testing runs
against the **processor sandbox**; **production requires the church's own
PayArc merchant** — a business step, and the go-live
gate. Config via env: `PAYARC_MERCHANT_KEY`, `PAYARC_API_BASE`
(`testapi.payarc.net` vs prod), `PAYARC_WEBHOOK_SECRET`.

**Routes.** Two new API routes (the app otherwise uses only `auth/confirm`):
`app/api/payarc/return/route.ts` (browser return → re-fetch → redirect to
`/billing?paid=1`) and `app/api/payarc/webhook/[secret]/route.ts` (webhook trigger
→ re-fetch → update row). Both re-fetch; neither trusts its payload.

## Update (2026-07-22) — embedded hosted-fields rail implemented

The **embedded fields** path (previously "the future upgrade" below) is now built
alongside hosted checkout, because its client-side recipe is proven (2026-07-22
spike harness) and it's the better UX (in-app card entry, no redirect):

- **`components/payarc-fields.tsx`** loads jQuery + PayArc's
  `iframeprocess.js` (`initPayarcTokenizer(clientId, settings)` →
  `getPayarcToken()`), which injects card-number/exp/CVV **iframes** — the PAN
  goes iframe → PayArc, never our DOM or server (PCI **SAQ-A**, same posture as
  hosted checkout). `components/billing-payments.tsx` hosts exactly **one**
  tokenizer instance in a one-at-a-time modal (the SDK binds fixed element IDs).
- The opaque token is charged server-side by **`chargeWithToken`**
  (`lib/actions/payments.ts`) → **`createCharge`** (`lib/payarc.ts`,
  `POST /v1/charges` with `token_id`, `capture:true`). This is *our* authenticated
  call, so its result is trusted directly — **no unsigned-webhook re-fetch needed**
  for the embedded happy path.
- **Hosted checkout is now latent, not wired.** `startCheckout` + the
  return/webhook routes (with their re-fetch trust model) all still exist and work,
  but **no button invokes `startCheckout`** anymore — the UI renders only the
  embedded fields. Kept as a proven rail we can re-wire if PayArc never enables the
  CNP gateway. ⚠ **Operational gotcha:** the UI offers embedded whenever the
  *Client ID* is present. If a real `NEXT_PUBLIC_PAYARC_CLIENT_ID` is set in prod
  **before** the gateway clears, `/billing` shows live card fields that 403 every
  card, with no path to the (working) hosted redirect. So either hold the prod
  Client ID until tokenization works, or gate embedded on charge-ability
  (`PAYARC_MERCHANT_KEY` present) instead of Client-ID presence.
- The row still advances to `paid` only via the **service role** (RLS grants
  students insert-`pending` but no self-serve `paid`).
- **Config:** browser needs the **public Client ID** as
  `NEXT_PUBLIC_PAYARC_CLIENT_ID` (distinct from the secret `PAYARC_MERCHANT_KEY`,
  which stays server-only for the charge). SDK host follows the API base
  (`testportal` vs `portal`). The UI offers embedded checkout when the Client ID
  is present; otherwise the "payment setup pending" banner shows.
- **Was gated on PayArc (resolved 2026-07-28 — see Update below):** tokenization
  403'd until the merchant's CNP gateway was enabled (support ticket) — the fields
  *rendered* and the form was live, but a charge couldn't complete. Verified
  in-app 2026-07-22: the three PayArc iframes inject into `/billing`'s modal on
  the dedicated project. Prod still needs the **church's own PayArc merchant**
  (the agent).

## Update (2026-08-07) — tokenization unblocked (2026-07-28)

**PayArc has resolved the support ticket.** Root cause on their side was a **missed account
configuration** — the sandbox merchant's CNP/e-commerce tokenization gateway had
never been routed. Since **2026-07-28** direct tokenization works in our sandbox,
confirmed live end-to-end: **tokenize → authorize → capture → refund, all green.**

What this changes in this ADR:

- The "blocked / not viable now" language in the 2026-07-22 Context sections above
  is **historical**, kept for the decision record. Embedded fields are a working
  rail, not a future upgrade.
- The Decision's parenthetical "swap to embedded fields later, once PayArc enables
  the CNP gateway" has happened: the embedded rail built in the 2026-07-22 update
  is now chargeable rather than merely renderable.
- The **operational gotcha above is retired for the sandbox** — a present
  `NEXT_PUBLIC_PAYARC_CLIENT_ID` no longer implies a card form that 403s. The
  underlying advice (gate embedded on charge-ability rather than Client-ID
  presence) is still the more robust config for a brand-new merchant.

Caveats that still stand, unchanged:

- **Prod still requires the church's own PayArc merchant** (boarded under the
  agent) — the go-live gate, a business step, unaffected by this fix. That merchant
  will need its own CNP gateway confirmed before its first live charge.
- **Webhooks are still unsigned** (no HMAC, no signing secret), so the re-fetch
  trust model and URL-path secret in the Decision above remain mandatory for the
  hosted-checkout rail.
- Hosted checkout **remains latent but functional** — still a proven fallback.

## Alternatives considered

- **PayArc embedded fields now** — rejected *at the time* (2026-07-22): blocked by
  PayArc (support ticket); would have shipped a non-working checkout. Kept as the future
  upgrade. **No longer a live objection** — the support ticket was resolved and tokenization
  has worked since 2026-07-28 (see Update 2026-08-07).
- **Subsplash Giving** (the church already has it) — a "$99 Seminary Registration"
  fund is near-zero build, but payment lives outside the LMS (no automatic
  paid-status back to the student record without manual/API reconciliation).
  Deferred to the owner's call; this ADR builds PayArc per his direction.
- **Stripe** — cleaner DX, but the church's processing relationship is PayArc
  (the agent); a second processor is avoidable.
- **Trusting the webhook payload** — rejected: PayArc doesn't sign; authenticity
  can't be proven, so re-fetch is mandatory.

## Consequences

- `/billing` replaces `ComingSoon` with a real pay-the-fee page + status.
- New `lib/actions/payments.ts` (`startRegistrationCheckout`), new
  `lib/payarc.ts` client (server-only, merchant key), two API routes.
- Migration 018 (`registration_payments`) + `soft_delete` branch + types regen.
- New env vars on Vercel; **prod blocked on the church's PayArc merchant**.
- Admin surface (later): who has paid — a column/section in `/admin/users` or a
  new `/admin/registrations`. v1 can start with the student-facing flow + the
  paid rows visible to admins via RLS.

## Update 2026-08-11 — certification sandbox run (processor support)

PayArc's certification requires one representative sandbox request per endpoint
with its `X-Request-Trace-Id`. `scripts/payarc-cert-run.mjs` fires the full set
against the church's sandbox merchant; `lib/payarc.ts` now logs method, path,
status and trace id for every outbound call, so re-certifying needs no harness.
All seven endpoints returned Success on 2026-08-11.

Three things the run corrected, none of which were visible without live calls:

- **`voidCharge` never worked.** PayArc requires a `reason` field; we sent `{}`
  and got 422 every time, so `reversePayment` silently fell through to the
  refund path on every reversal. Now sends `reason`.
- **`GET /orders/{id}` rejects the merchant key** ("Unauthenticated", trace
  `a27994ec`). It authenticates with the per-order `token` returned by
  `POST /orders` — now persisted in `registration_payments.payarc_order_token`
  (migration 025) and passed by `confirmOrderById`, which must therefore read
  the row *before* the re-fetch.
- **That order-retrieve payload carries no `status`/`charge_id`.** It is the
  checkout-page bootstrap, not a settlement record. The merchant-authenticated
  settlement check is `GET /charges/{id}` (returns `status` +
  `captured`); `GET /orders` list-filtering by id or reference does not work
  (`?id=`, `?ref_id=`, `?order_reference=` are all ignored; `?search=` matches
  nothing).

**Open:** the hosted-checkout rail's paid-detection is therefore still
unverified — `getOrderStatus`'s `paid` regex tests a field the retrieve does not
return. Confirming it needs a real browser payment through
`payment_form_url` in sandbox, after which the correct fix is likely to key
confirmation on the charge id rather than the order. The embedded-fields rail is
unaffected: `createCharge` returns an authenticated result we trust directly.

Sandbox test card: `4012000098765439`, cvv `999` (`4111111111111111` is rejected
"Invalid CVV").

## Update 2026-08-11b — settlement endpoint corrected; recurring stack pre-verified

PayArc's certification tracker listed the endpoint the previous update was
missing: **`GET /v1/orders/{id}/charge`**. It takes the merchant key and embeds
the real charge under `charge.data[]` (empty until the payer pays), so
`getOrderStatus` now calls it and decides settlement with `classifyCharge()` —
the same partial-approval/authorization-hold logic the embedded rail uses,
rather than a regex over an order status string. Migration 025's
`payarc_order_token` column is therefore unnecessary and 026 drops it; no
per-order credential is stored.

**Recurring stack verified ahead of the build** (`scripts/payarc-cert-subscriptions.mjs`,
18/18 green in sandbox) so monthly tuition — currently rejected by
`deriveAmountCents` — has a known shape when it is built:

- `POST /v1/plans` needs `name`, `amount` (cents), `interval` (day|week|month|year),
  `statement_descriptor` (5–25 chars) and `plan_type`, whose enum is
  **physical|digital** — there is no "recurring" value. Returns `plan_id`, not `id`.
- `POST /v1/customers` returns `customer_id`, not `id`.
- **The card is attached by `PATCH /v1/customers/{id}` with `token_id`.** Passing
  `token_id` at creation silently does nothing (`source_id` stays null) and
  `POST /v1/customers/{id}/cards` is a 404. A subscription for a sourceless
  customer 409s "Customer has no source attached".
- `PATCH /v1/cards/{id}` needs `exp_month` AND `exp_year` together; a lone
  `exp_year` 409s "The value of element 'expirationDate' is not valid".
- Lifecycle order is load-bearing: cancel → delete subscription → delete card →
  delete customer → delete plan.

Certification rows for those endpoints are captured but marked "not yet in
production flow" — PayArc certifies how an integration calls an endpoint, so
they should only be claimed as in-flow once monthly billing actually ships.

## Update 2026-08-11c — the certification set is the hosted-fields rail

PayArc highlighted 8 rows on the tracker as required, and the shape of that set
is itself information: `/v1/charges` (create/list/retrieve/void/refund),
`/v1/api/token`, and the two hosted-fields endpoints `/v1/get-iframe` and
`/v1/get-token`. Hosted-checkout `/v1/orders` is NOT in it — PayArc reads our
integration as the embedded rail. All 8 return Success.

Three things learned getting there:

- **The hosted-fields endpoints live on the PORTAL host, not the API host.**
  `initPayarcTokenizer` calls `https://testportal.payarc.net/v1/get-iframe?user=<CLIENT_ID>`
  with no Authorization header — `user` is the public client id, not the merchant
  key, and calling it on `testapi.payarc.net` with a bearer token 403s.
- **`GET /v1/api/token` returns our own `client_id`** — `DkYEWzPL33jzPw3j` for the
  sandbox merchant. `NEXT_PUBLIC_PAYARC_CLIENT_ID` was unset, which is why
  `embeddedAvailable` was false and the embedded form never rendered locally; it
  is now set in `.env.local` (public value, safe in the browser bundle).
- **`get-token` needs real card entry.** get-iframe returns per-field iframes
  sharing one `uuid`; each field POSTs to `/v1/insert-field` on blur, and
  `get-token?uuid=` 422s "Missing or unexpected fields" until all four (including
  ZIP) have landed. Certified by driving the real iframes in Chromium rather than
  by faking the call.

## Update (2026-09-06) — monthly tuition subscriptions implemented

The Decision above routed `monthly_1yr` / `monthly_3yr` to "PayArc subscription
(`createPlan`/`createSubscription`)" and the code shipped with that path
rejected on both rails (`deriveAmountCents` returned "Monthly billing isn't
available online yet"). That rejection is now lifted for a **third rail**:
a card token from the existing hosted-fields tokenizer creates a **PayArc
customer with a saved card**, which is attached to **one recurring plan**.

**Migration 030 — `tuition_subscriptions`.** A separate table, not a row in
`registration_payments`. RLS mirrors 018 exactly (SELECT own-or-`is_admin()` —
never `is_staff`; INSERT own as `'pending'`; UPDATE admin-only; no DELETE policy
and DELETE revoked, per ADR-002). A unique partial index on `(student_id)` where
`status in ('pending','active')` prevents a student holding two plans.

**No per-cycle payment rows.** We record the *agreement*, not the charges. PayArc
bills each cycle on its own schedule and we cannot observe those cycles:
`GET /v1/subscriptions/{id}` **404s** (only the LIST is retrievable — the
certification sweep only ever exercised List/Update/Cancel, so this was
unobserved until 2026-09-06), the create response carries no charge id, and
webhooks are still unsigned with no signing ETA (PayArc, 2026-08-18). Fabricating
"paid" rows for charges we cannot verify would be worse than PayArc's dashboard
being the cycle-level ledger, which it is.

**⚠ Term enforcement is OURS — PayArc subscriptions have no cycle limit.**
Probed against the sandbox 2026-09-06: `cycles`, `end_date` and `no_of_payments`
are all accepted with a **201 and then silently ignored** (`end_at` comes back
`null`); `total_cycles`, `iterations`, `billing_cycles` and `cancel_at` collide
with PayArc's duplicate-request guard; and `cancel_at_period_end` **PATCHes
straight back to 0**. So a "1 year" plan bills forever unless we stop it. The
stop is `tuition_subscriptions.ends_at` (start + `months`) plus a **daily Vercel
cron** at `app/api/payarc/subscription-sweep` (new `vercel.json`, 08:00 UTC,
guarded by `CRON_SECRET`) that cancels at PayArc and marks the row `'completed'`.
`ends_at` is deliberately a **date, not a charge counter** — we do not claim to
know how many charges landed. **This route is load-bearing: without it we charge
real people past their term.**

**⚠ The first cycle is billed immediately** on subscription creation (verified —
a captured charge appears against the customer the same second). The checkout
copy says so: "the first payment is charged today."

**One plan, pinned by env.** Both monthly options bill $100/mo and differ only in
term, which PayArc cannot express — so a single plan serves both, created once
per merchant by `scripts/payarc-create-monthly-plan.mjs` and pinned as
`PAYARC_MONTHLY_PLAN_ID`. Minting a plan per checkout would litter the merchant
with junk plans and race. `subscriptionsConfigured()` is false without it, so the
monthly buttons stay dark — the same plug-in-ready degradation as
`payarcConfigured()`.

**Fail-closed ordering is stricter than for one-time charges**, because a
subscription we cannot record is a *recurring* charge with no record. Every
config check (`payarcConfigured` + `subscriptionsConfigured` + `serviceConfigured`)
runs before PayArc is touched; the row is inserted first; PayArc ids are persisted
the moment they're known. A throw *after* subscription creation leaves the row
`'pending'`, never `'failed'` — PayArc may have created it anyway (its duplicate
guard 409s "Possible Duplicate Request" on a double-submit), and 'failed' is how a
billed student would show as unsubscribed.

**Cancellation is `PATCH /subscriptions/{id}/cancel`, never `DELETE`** — DELETE
destroys PayArc's own record of the agreement (ADR-002). It is admin-only
(`cancelTuitionSubscription`): PayArc is cancelled *first* and the row moves to
`'canceled'` only once billing has actually stopped, so the portal never shows
"canceled" against a card that is still being charged.

**API traps earned (all cost a failed call):** the customer id field is
`customer_id`, not `id`; the card **must** be attached by a follow-up
`PATCH /customers/{id}` with `token_id` — passing it at creation is accepted and
does nothing, after which the subscription 409s "Customer has no source attached";
`POST /customers/{id}/cards` is a 404; the plan id field is `plan_id`, not `id`;
`plan_type` is `physical|digital`; `statement_descriptor` is required, 5-25 chars,
and is what the student sees on their statement each month.

**Still out of scope:** `per_course` ($240) and online-specific pricing (online
isn't open). Deferring `deriveAmountCents`'s monthly rejection was NOT relaxed —
it still stands for the one-time rails, so a monthly plan can never be charged as
a single $100 (or $1,200) hit; `deriveSubscription` is a separate derivation.

**Production is unaffected until the merchant exists.** `NEXT_PUBLIC_PAYMENT_FALLBACK_URL`
(the Subsplash stopgap) is set in prod and takes precedence over every embedded
rail, and `PAYARC_MONTHLY_PLAN_ID` is unset there — so monthly stays dark in
production no matter what ships. Go-live order: board the church's merchant
(the agent) → confirm its CNP gateway is routed (this recurs per merchant;
the support ticket cost the sandbox merchant 20 days) → run
`scripts/payarc-create-monthly-plan.mjs` against it → set the PayArc env vars +
`CRON_SECRET` → remove the fallback URL.

**Exact server env for the monthly rail** (in addition to the one-time rail's
`PAYARC_MERCHANT_KEY` / `PAYARC_API_BASE` / `NEXT_PUBLIC_PAYARC_CLIENT_ID` /
`SUPABASE_SERVICE_ROLE_KEY`):

| Var | Why it is load-bearing |
|---|---|
| `PAYARC_MONTHLY_PLAN_ID` | The one recurring plan every subscription attaches to. Unset ⇒ the monthly cards stay disabled and `startSubscription` refuses before touching PayArc. |
| `CRON_SECRET` | Authorizes the daily sweep. **Unset ⇒ `/api/payarc/subscription-sweep` 404s silently and never sweeps** — i.e. every finished 1-year plan keeps billing forever, the exact failure the route exists to prevent. Vercel sets this automatically when a `crons` entry is deployed; verify it is present rather than assuming. |

The sandbox plan created while building this is `plan_6eb3f476` ("Example Seminary
Monthly Tuition", 10000 usd/month) — that is the id to use for local/preview
testing. The church's merchant needs its own; ids are not portable.

**Stuck `'pending'` rows.** If `createSubscription` throws, we deliberately leave
the row `'pending'` (the call may have succeeded at PayArc). The partial unique
index then blocks that student from subscribing again — correct, since we must
not risk a second live subscription. An admin resolves it from `/billing`: the
row shows a **"Clear record"** button whose confirm copy says to check PayArc
first and cancel there if a subscription exists. Clearing sets the row to
`'failed'`, which the index excludes, so the student can retry. It never claims
PayArc was cancelled, because we cannot prove it was.

## Update 2026-11-05: online-first pricing

**Supersedes** the in-person price sheet in "Context" (tuition plans
`monthly_1yr`/`monthly_3yr`/`prepay_*`, the $1,200/$3,600 figures and prepay
percentages), the "per_course deferred" note, and the entire
"Update (2026-09-06) — monthly tuition subscriptions" section (PayArc plan,
`PAYARC_MONTHLY_PLAN_ID`, the subscription sweep, "Clear record"), plus the
$25/month discount rules in `docs/business-rules/lms-rules.md`.

The school is now online-first (live online classes Mondays 6-9pm, all recorded;
8-10 week courses; first year only). The price sheet is:

- **$240 per course**, paid before the course starts.
- **$99 registration, yearly.**
- Both **non-refundable** (acknowledged at application and before paying).
- No prepay, no monthly plans, no discount, no $1,200 annual.
- A certificate per course on completing and passing.

The PayArc one-time card rail, tokenization, refund path and the rest of this
ADR's payment mechanics are unchanged. Code changes (a `course` payment kind,
retiring plans/subscriptions and the sweep cron) are tracked in
`a design note (not included)` Phase 0 items 0.1-0.3; until they ship,
the code still reflects the superseded plans.
