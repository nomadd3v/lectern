# ADR-018 — Countable entry points (`/go/<slug>`)

**Status:** Accepted (2026-08-09; the owner asked for a distinct link that redirects,
so hits on it can be counted without a third-party shortener)

## Context

The seminary open house needed a printable/QR address for the application page.
The first pass used a Bitly short link, which was wrong on two counts: the free
tier will not let us repoint an existing link (so a printed QR is frozen
forever), and a click count is the least interesting number available to us.
`lms.example.edu` is our own domain serving our own app in front of our own
database — a visitor is already on infrastructure we control.

The constraint that shapes everything: **the visitor is anonymous.** They have
not signed in — signing up is the thing we are trying to get them to do. So the
usual "server action behind an auth gate" shape does not apply.

## Decision

**A `/go/<slug>` route that records a hit and redirects.**
`app/go/[slug]/route.ts` (a GET route handler since the 2026-11 addendum) is `force-dynamic` (a cached response would never reach
the server and would never be counted), records the visit, and redirects to the
real page.

**Destinations come from a code-side map, never from the URL.**
`lib/tracked-links.ts` maps slug → path. An unknown slug 404s. This is
deliberate: `/go/?to=<anything>` would be an open redirect, and this repo already
guards that on the `next` parameter. Adding a campaign is a one-file change, so
the client can be handed `/go/open-house`, `/go/flyer`, `/go/slide` on request.

**Writes go through a security-definer RPC, not an INSERT policy.**
`lectern.record_link_hit(p_slug, p_referrer, p_user_agent)` is granted to
`anon` and `authenticated`; `lectern.link_hits` has **no INSERT policy** at
all. Same shape as `submit_quiz_attempt` — the RPC pins exactly which columns get
written and clamps input lengths, so granting anonymous write access does not
grant anonymous write access *to the table*. SELECT is admin-only; the rows hold
visitor metadata.

**Recording never blocks the redirect.** If the RPC errors we log and redirect
anyway. A lost analytics row is a rounding error; a QR code that dead-ends in
front of a prospective student at an open house is not.

**ADR-002 posture:** no DELETE policy, DELETE revoked from `authenticated`,
`deleted_at` for console-only cleanup. No `soft_delete` RPC branch — nothing
in-app deletes hits (mirrors 018/019).

## Consequences

- We can distinguish a flyer QR from a slide from a website link, and — because
  applications are rows in the same database — later join a slug through to
  applications started and submitted. A shortener stops at the first click.
- Printed QR codes stay repointable forever: the slug's destination is a line of
  code, not a paid feature.
- `/go` is public in `proxy.ts` and disallowed in `robots.ts` (it is an entry
  point, not a page worth indexing).
- Not built: an admin surface for the counts. Read them from the table until
  someone actually needs a chart.

## Addendum (2026-11-08): ad attribution (migration 040)

Ahead of the Facebook/Instagram push, hits are tied to applications.

- `/go/<slug>` is now a GET route handler (it must set a cookie, which a page
  cannot). New slugs: `fb-local`, `fb-region`, `fb-retarget`, `google`, `slide`,
  `app`, `email`. An optional `?v=<variant>` (`^[a-z0-9-]{1,32}$`, else ignored)
  names the creative and is stored in `link_hits.variant`.
- A first-touch cookie `ign_src` (`<slug>` or `<slug>:<variant>`; httpOnly, secure,
  lax, 60 days) is set only if absent. `submitApplication` reads it server-side,
  re-validates it against the slug map and stores it in `applications.source`.
  The applicant can also self-report `applications.heard_about`.
- `record_link_hit` gains an optional `p_variant`; 039's tenant logic is unchanged.
- `/admin/analytics` "Where students come from" uses two SECURITY INVOKER
  functions (`attribution_by_source`, `attribution_heard_about`), so RLS (admin +
  tenant) applies and the 1000-row PostgREST cap is not a problem.
- Known limits: the cookie is per-browser (phone ad click then laptop apply shows
  as "direct / unknown"); `source` is applicant-writable under the owner UPDATE
  policy (constrained by CHECK), so treat it as marketing data, not evidence.
- ADR-002: no DELETE policy or grant added.
