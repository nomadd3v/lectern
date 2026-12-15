# ADR-025: Gated on-demand class video (Cloudflare Stream VOD)

**Date**: 2026-12-07  **Status**: Accepted and live (2026-12-08): seven OT Survey recordings play behind signed tokens; masters copied to private R2. Plan: `a design note (not included)`. This is the VOD half of ADR-020.

**Context**: Class recordings are Dropbox links (`lessons.recording_url`), forwardable to anyone. Decision room `video-hosting-20261207` (6/6) chose Cloudflare Stream with signed per-viewer tokens, masters in private R2, Mux as a fallback behind the same interface.

**Decision**
- `lessons.stream_video_uid` (nullable, migration 047, additive). `recording_url` stays as the fallback.
- The server mints an RS256 JWT (`sub` = uid, `kid`, `exp` = now + 6 h) with the account signing key, locally with `node:crypto`: no Cloudflare API call per view, no new dependency. The iframe URL is `https://customer-<code>.cloudflarestream.com/<token>/iframe`. Videos are uploaded with `requireSignedURLs: true`, so a bare uid plays nothing.
- `lib/video/playback.ts` is the only grant path: it re-reads the lesson under the viewer's RLS session, applies the pacing lock, then `decidePlayback` (`lib/video/entitlement.ts`). `renewLessonPlayback` (server action, rate-limited) mints a fresh token after expiry.
- Pay gate `VIDEO_PAY_GATE=on` additionally requires a paid `kind='course'` row (or waiver / alumni / unbilled course). Ships OFF (enrollment-only, the same audience as the Dropbox link). Turning it on locks out unpaid active students and needs the owner's go.
- Unset `CF_STREAM_*` env = mock provider, nothing renders, Dropbox card unchanged.
- The Stream API token is not given to Vercel (the app never calls the Cloudflare API); only the signing key vars are runtime secrets.
- Mux mapping: a `kind: "mux"` provider would implement the same `signPlayback` with a playback id (the uid check already admits Mux ids).

**Revisit**: ADR-020 wants a church-owned Cloudflare account, this uses a developer-owned Cloudflare account, set up for the pilot. Stream Starter Bundle (1,000 stored minutes); masters live in the private bucket `main-seminary-masters` (no public domain, no r2.dev). Playback host is `cloudflarestream.com`, not `example.edu`. Retention: videos stay playable, no archive automation. Resume position (`lesson_watch_progress`) is phase 2. All 7 masters were copied to `main-seminary-masters/ot-survey/<lesson-id>.mov` on 2026-12-08 and verified (byte size + sha256 on the runner); Stream keeps no downloadable original, so these are the copies of record. The Dropbox files are untouched.

**Known trade-offs (review 2026-12-07)**: the token is a 6 h bearer URL with no viewer binding, so a dropped or re-locked student keeps playback until it expires and a forwarded iframe URL works until then (shorter TTL plus renewal is the lever). The signing key is account-wide and the uid check is format-only, so a course instructor who knows another course's uid could attach it; uids are not discoverable by students, and the staff form is trusted, but a uid-ownership check belongs with the in-app attach action in phase 2.
