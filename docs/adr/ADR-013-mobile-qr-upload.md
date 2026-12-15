# ADR-013 — QR → phone-camera upload hand-off

**Status:** Accepted (2026-07-23). Pattern adapted from internal **demo-builder**
(`/upload/<uuid>` + client `qrcode` + poll), hardened for a public, RLS-scoped app.

## Context

Uploading documents from a desktop is awkward when the file is a physical object
(a diploma, a hand-written assignment). demo-builder solves this with a "scan a QR
on the desktop → upload from your phone's camera → desktop picks it up" hand-off.
We want the same on `/apply` (Diploma/GED + Transcript) first, then assignment
submissions and staff lesson materials.

**demo-builder's model does NOT port directly.** It is a single-operator LAN tool:
the QR encodes a bare session UUID, the `/upload/<id>` page and its API have **no
auth, no token, no expiry**, and writes go through a **service-role** route to a
**public** bucket. On a public production app that is an open write endpoint —
anyone could dump arbitrary files into Storage.

## Decision

A **stateless, HMAC-signed capability token** carries the authorization; the phone
never gets a login.

- **Token (no DB table).** The desktop (authenticated) mints a token encoding
  `{ uid, kind, ctx, sid, exp }`, HMAC-SHA256 signed server-side. The QR points at
  `/m/<token>`. Chosen over an `upload_sessions` table specifically to avoid the
  **ADR-002** trap: new tables must pick a DELETE posture, and app-level DELETE is
  revoked — so expired session rows would accumulate un-cleanable. A stateless
  token has nothing to store or garbage-collect; expiry is in the signature. HMAC
  key = `SUPABASE_SERVICE_ROLE_KEY` (server-only, never exposed; rotating it just
  invalidates in-flight 15-min tokens).
- **Signed upload URLs, not bytes-through-a-route.** The public mint endpoint
  (`POST /api/mobile-upload`) verifies the token + enforces limits, then
  `createSignedUploadUrl(path)` (service-role) and returns it; the phone uploads
  **direct-to-bucket** via `uploadToSignedUrl`. Not just "cleaner": Transcripts are
  PDFs that can't be canvas-shrunk under the 4.5 MB serverless body limit, so a
  route-POST would cap them; direct-to-bucket allows up to the 50 MB bucket limit.
- **Server-enforced limits** (never trust the client `accept=`): max 10 files,
  50 MB each, content-type allowlist (jpeg/png/webp/heic/heif/pdf), 15-min token.
- **uid-scoped paths keep existing RLS intact.** Files land under a `<sid>` folder
  inside each surface's normal prefix, keeping the segment that surface's SELECT
  policy matches:
  - application: `applications/<uid>/<sid>/…` — RLS `[2]=uid` (migration 017) ✓
  - submission: `submissions/<courseId>/<assignmentId>/<uid>/<sid>/…` — `[4]=uid` (002) ✓
  - material: `materials/<courseId>/<lessonId>/<sid>/…` — `can_access_course([2])` (002) ✓
  Because every target SELECT policy is **path-based** (not object-owner-based), the
  desktop — authenticated as the same uid / course-instructor — can `storage.list()`
  the `<sid>` prefix and see the phone's uploads even though their object owner is
  null (uploaded via a service-role-minted signed URL).
- **Desktop notify = poll.** The desktop `<MobileUploadPanel>` polls a
  `listMobileUploads(sid, …)` server action every ~3 s (it knows `sid` — it minted
  the token) and hands new paths to the surface's existing create action, which
  already records doc paths. Supabase Realtime is a later upgrade; poll matches
  demo-builder and needs no new infra.

**Verification note:** the phone can't reach `localhost` and desktop Chrome's
`capture=` is a no-op, so end-to-end (camera) verification happens on prod with a
real device / mobile emulation — the same constraint as the magic-link flow.

## Consequences

- New: `lib/mobile-upload.ts` (token + limits + per-kind path builder),
  `lib/actions/mobile-upload.ts` (`createMobileUploadToken`, `listMobileUploads`),
  `app/api/mobile-upload/route.ts` (public mint), `app/m/[token]/page.tsx` (mobile
  page), `components/mobile-upload-panel.tsx` (reusable QR + poll). Dep: `qrcode`.
- **Requires `SUPABASE_SERVICE_ROLE_KEY`** in the server env (local + prod). Not
  previously provisioned; adding it also unblocks ADR-012 payment confirmation.
- No migration, no new table, no new RLS.
- Built + verified on the **application** surface first (the only testable one),
  then extended to submissions + materials, which reuse the same core.
