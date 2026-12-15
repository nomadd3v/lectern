# ADR-020: Gated class live-streaming (Cloudflare Stream)

**Date**: 2026-10-19  **Status**: Proposed. the owner chose Cloudflare Stream on 2026-10-19; nothing is built yet.
**Update 2026-12-07**: the VOD half shipped in ADR-025; live inputs are still not built.

**Context**: Example Seminary relaunches next semester with classes both online and
in person. Online students should watch the class **live inside the LMS**, and later
the replay. Only approved, enrolled students should be able to watch. An unlisted
YouTube link is a soft gate, because a forwarded link plays for anyone. A Vimeo
domain-lock still isn't tied to the student. The on-site PC already runs OBS (the
"Seminary" scene) and records to Riverside (Grow plan) for transcripts.

**Decision**: Use Cloudflare Stream live inputs, with playback through signed tokens
that the LMS mints per viewer.

- **Ingest**: create one live input per course with
  `recording.mode = "automatic"`, `recording.requireSignedURLs = true` and
  `recording.allowedOrigins = [LMS domains]`. OBS streams to `rtmps.url` +
  `streamKey`. Each course's stream key goes in an OBS profile on the on-site
  PC. OBS also keeps feeding the Riverside virtual camera, which handles the
  transcripts.
- **Gate**: the lesson page is a server component. It already runs
  `requireApproved()`, and RLS already decides lesson visibility (enrolled,
  staff, alumni read-only per migration 008). It then signs an RS256 JWT
  locally with a Stream signing key (`POST /stream/keys`, stored once):
  `sub` = live input UID (during class) or recording video UID (replay),
  `kid`, and `exp` = class length + buffer, which must be ≤ 24 h. No Cloudflare
  API call happens per view. A forwarded token expires, and the page itself
  won't render for anyone who isn't enrolled.
- **Player**: an `iframe` whose `src` is built in JSX as
  `https://customer-<code>.cloudflarestream.com/<token>/iframe`. This
  follows the ADR-008 iframe rules: no string-built HTML and no
  `dangerouslySetInnerHTML`. It adds Cloudflare Stream as the second
  allowlisted provider.
- **Schema** (new migration, `lectern`):
  - `course_streams (course_id pk, live_input_uid, created_at)`, staff-only
    RLS. The stream key is **never** stored; staff read it in the Cloudflare
    dashboard or OBS.
  - `lessons.stream_video_uid text null`: the recording, attached after class.
  - `lessons.live_at timestamptz null`: while set and "now" falls in the class
    window, the lesson plays the live input instead of the recording.
  - DELETE posture follows ADR-002: no DELETE policy, so clearing a stream link
    is an UPDATE to null.
- **Recording → lesson**: a staff server action "Attach latest recording"
  calls `GET /stream/live_inputs/{uid}/videos` and stores the newest `ready`
  UID. This is a server action, not a webhook route. Only one API route exists
  (`app/auth/confirm`), and that stays true.
- **Transcripts**: the Riverside transcript gets attached to the lesson by
  paste or upload. The `session_transcripts` and full-text-search library
  (roadmap item 4) builds on top of that later.
- **Secrets** (Vercel env, server-only): `CF_ACCOUNT_ID`,
  `CF_STREAM_API_TOKEN` (Stream:Edit), `CF_STREAM_KEY_ID`, `CF_STREAM_JWK`,
  `CF_STREAM_CUSTOMER_CODE`.

**Cost**: $5 per 1,000 min stored and $1 per 1,000 min delivered, with no
encoding charge. Example: 15 viewers × 3 h × 4 classes/month is about 10.8k min
delivered (≈ $11) plus 720 min stored per month, which accumulates at about
$3.60 per month added.

**Ownership**: the Cloudflare account belongs to the **church**, not the owner, the
same way Riverside moved to `user@example.test`.

**Open items (spike before building)**:
1. Confirm that a signed token whose `sub` is a **live input UID** gates the
   in-progress live stream, and not only its recordings. Cloudflare's docs
   imply this but don't state it.
2. Set `deleteRecordingAfterDays` (null = keep forever) once the professor decides on
   replay retention.
3. Decide on latency: standard HLS (~15–30 s) is fine with chat-based Q&A.
   `preferLowLatency` is beta.

**Alternatives rejected**:
- **YouTube unlisted**: free, but forwardable. It's acceptable only as the
  interim test while this gets built (needs the `/live/` URL fix in
  `getYouTubeId`).
- **Vimeo**: domain-locked rather than tied to the student, and live
  streaming needs a higher-priced tier.
- **Riverside's own streaming**: it pushes to public destinations and has no
  per-viewer gate.
