# ADR-008: Embed security posture

**Date**: 2026-07-18  **Status**: Accepted — as-built (shipped to main 2026-07-19, GATE C). v1 = YouTube-only provider allowlist; raw html-embed remains DEFERRED behind the 7-item gate below.

**Context**: Teachers want rich embeds in lessons. Arbitrary HTML in stored
content is an XSS/session-theft surface (full analysis:
a design note (not included)). Storage stays
markdown + directives with rehype-sanitize; no `rehype-raw`, ever (ADR-006).

**Decision**:
- **v1 = provider allowlist**: `:::youtube` via the existing
  `getYouTubeId`/`YouTubeEmbed` helpers in `components/markdown.tsx`; the
  directive design leaves room for more allowlisted providers later.
- **Iframe rules for any embed**: `src`/`srcdoc` built in JSX only
  (React-escaped attributes — never string-concatenated HTML, never
  `dangerouslySetInnerHTML`); any postMessage listener validates
  `event.source` against the specific iframe's `contentWindow` AND a
  per-render nonce echoed by the frame before trusting any message; height
  messages clamped.
- **Raw `:::html-embed` is DEFERRED** behind a 7-item gate; it may only be
  un-deferred when ALL of the following hold:
  1. Rendered exclusively in a sandboxed iframe: `sandbox="allow-scripts"`,
     never `allow-same-origin`.
  2. `srcdoc` assembled in JSX only; no string-built HTML, no
     `dangerouslySetInnerHTML` anywhere in the render path.
  3. Stored payload never parsed into the page's markdown AST as HTML — no
     `rehype-raw`; the directive body is an opaque string.
  4. postMessage hardening: `event.source === iframeRef.current?.contentWindow`
     AND a per-render random nonce echoed in every message; heights clamped.
  5. Authoring restricted to admin role at introduction, behind a
     server-checked feature flag acting as a global kill-switch.
  6. `referrerpolicy="no-referrer"`; no app data interpolated into the embed
     document; CSP reviewed so the app cannot be framed by the embed.
  7. An e2e check proves hostile payloads (cookie-exfil script,
     `<img onerror>`, srcdoc attribute breakout) render inert.

**Consequences (as-built, 2026-07-19)**:
- Shipped embed surface is `:::youtube` only. `YouTubeEmbed`
  (`components/markdown.tsx`) builds the iframe `src` in JSX as
  `https://www.youtube-nocookie.com/embed/{id}`; the 11-char id is
  regex-extracted by `getYouTubeId`, and an unparseable URL renders `null` —
  no attacker-controlled string ever reaches an iframe attribute.
- No postMessage listener exists anywhere in the render path, so the
  source-validation + nonce rules above are dormant; they bind the FIRST
  embed that wants height messaging.
- The iframe carries `allow=…` + `allowFullScreen` but no `sandbox` and no
  `referrerpolicy` — acceptable for the fixed youtube-nocookie origin. Open
  nit: add `referrerpolicy="no-referrer"` if lesson-URL leakage to Google
  ever matters.
- `:::html-embed` exists in code only as a byte-faithful preservation block
  (`lib/editor/blocks.ts` / `parse.ts` / `serialize.ts`): not authorable in
  the UI, not in the renderer's `KNOWN_DIRECTIVES`, so the student render
  path drops it entirely. The 7-item un-defer gate is untouched.
- Sanitize posture verified repo-wide at ship: `rehype-sanitize` with
  `defaultSchema` widened only by the five `lms*` directive tags/attrs and
  the `storage:` src protocol; zero occurrences of `rehype-raw`,
  `dangerouslySetInnerHTML`, or `srcdoc` in app code (docs/spike files only).
- Unknown block directives are dropped (render nothing) by the student
  renderer — the containment default documented in ADR-006's as-built notes.

**Alternatives Considered**: sanitized raw-HTML pass-through (rejected —
sanitizer drift risk, and rehype-raw reintroduces the parse surface);
oEmbed-everything (rejected for v1 — server fetch complexity for marginal
provider coverage).
