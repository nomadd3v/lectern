# ADR-006: WYSIWYG editor & storage format

**Date**: 2026-07-18  **Status**: Accepted (GATE A closed 2026-07-18 — the owner picked the hybrid)

**Context**: Authoring-v2 (a design note (not included), design record
docs/ux-sweep-2026-07-18/) replaces the raw-markdown textarea with a true
WYSIWYG composer: no markdown syntax visible to teachers, ever. Locked
decisions §2 of the build plan bound this ADR.

**Decision**:
- **Editor engine — GATE A outcome (the owner, 2026-07-18): the HYBRID** —
  hand-rolled block shell (the mockup-v2 pattern: app-owned block model,
  insert menu, drag-reorder, per-block editors) with a minimal **Lexical**
  instance as the inline typing surface inside text-ish blocks
  (RichTextPlugin + HistoryPlugin + LinkPlugin). Spike evidence
  (a design note (not included) + /spike/hybrid demo): Lexical
  0.48.0 installs clean on React 19.2.4/Next 16.2.10; measured bundle cost
  ~88 KB gz (not the 30–50 KB core-only estimate); Google-Docs-style paste
  normalizes losslessly to bold/italic/links; stepwise undo/redo; needs a
  client-only mount gate (SSR hydration mismatch otherwise). Blocks are NOT
  Lexical nodes — a new block type stays a React component + serialize/parse
  case; the inline layer is a narrow, swappable md-in/md-out interface.
  Tiptap rejected (lossy round-trip, second markdown engine, heaviest);
  Milkdown documented fallback (remark-native but needs a custom node per
  block to reach true WYSIWYG; storage format keeps a wholesale migration
  path open). No stack change required.
- **Spike-surfaced format fixes to honor in P2.2/P2.3**: F1 — emit
  `:::youtube{url=…}` as a CLOSED container (unclosed swallows the next
  block); F2 — remark-directive eats `:14`-style text directives, so parse
  by raw-slicing source spans and render text/unknown directives as literal
  source, never as nothing; F3 — the `:::quizlet` body is a bespoke DSL
  parsed by app code only, never by the markdown AST.
- **Storage format**: markdown + directives in the existing `content_md`
  columns. No HTML storage. No `rehype-raw`, ever. Directives parsed with
  remark-directive, rendered by custom react-markdown components inside the
  existing rehype-sanitize posture.
- **Serialization contract** (`lib/editor/serialize.ts` / `parse.ts`):
  - GFM pipe tables (escape `|` in cells on write).
  - `:::quizlet` — ungraded in-lesson knowledge check; questions/options/
    correct marker/explanation stored INLINE in the directive payload. Never
    graded; answers never persisted; completion tick reuses
    `lesson_completions`.
  - `:::youtube{url=…}` — provider-allowlisted embed (v1: YouTube only).
  - `:::callout{type=…}`.
  - `:::columns` with `::col` separators — the one block whose stored form is
    app-renderer-specific; stacks vertically on mobile.
  - `![…](storage://…)` image refs resolved to signed URLs at render.
  - Parser must load every existing plain-markdown `content_md` losslessly
    (plain markdown → text blocks).
- **Lesson visibility model**: migration 011 (number shifted during execution;
  009/010 became the quiz_options soft-delete + corrective) adds
  `lessons.published_at timestamptz default now()` (nullable — NULL = draft); new-UI drafts
  insert NULL; student SELECT policy gains `published_at is not null`; staff
  SELECT unchanged (avoids the UPDATE-into-invisible RLS trap).

**Consequences**:
- **P2.10 (assignment instructions)**: the full hybrid editor mounts in
  form-field mode (`name="instructionsMd"`, matching MarkdownEditor's prior
  contract) rather than falling back to a textarea — it composed cleanly with
  `AuthForm`/`useActionState` with no changes needed. `courseId` is passed
  (enables YouTube-title autofill) but `lessonId` is not, since assignments
  have no per-lesson storage scope — the image block's upload therefore stays
  disabled there (`materialPath` needs both ids); pasting an external image
  URL still works. `components/markdown-editor.tsx` is kept: it's still used
  by `discussions/new`, out of this work's scope.
- **P2.7 (lesson composer)**: layout follows mockup-v2's `vComposer` — header
  row (back link, inline title, save indicator, Edit/Student-view toggle)
  above a two-column grid (editor left, a narrow right rail with the
  visibility switch and the files section). Diverges from the mockup by
  adding an inline section-header field (mockup-v2 doesn't model
  `section_title`) and keeping the lesson-delete action as a separate
  full-width card below the grid, not in the mockup's scope.

**As-built notes (P3.7 final pass, 2026-07-19)**:
- Shipped block union (`lib/editor/blocks.ts`): h1/h2/h3, p, quote, ul/ol, img,
  hr, youtube, callout, quizlet, table, columns — plus three preservation-only
  types never authored fresh: `markdown` (byte-faithful raw fallback),
  `htmlEmbed` (deferred feature, re-emitted verbatim, never rendered to
  students), `unknownDirective` (literal source).
- F1/F2/F3 honored in the editor lane: `:::youtube` emits closed
  (`serialize.ts`), text directives raw-sliced to literal source, quizlet DSL
  parsed only by `lib/quizlet-dsl.ts` (`node.children = []` before the AST can
  touch it). Pipe escaping in table cells + inverse unescape confirmed.
- **Known deviation from F2, render path only**: the student renderer
  (`lib/markdown-directives.ts`) renders unknown *text* directives as literal
  source but silently DROPS unknown *block* directives, while the editor
  preserves both losslessly. Deliberate containment default (unknown `:::`
  content never renders as anything); revisit only if legacy content with
  foreign directives ever appears.
- Lexical shipped at ^0.48.0, used solely in `components/editor/inline-editor.tsx`
  + `inline-md.ts`; client-only gate is two-layer (`next/dynamic` ssr:false in
  `lesson-editor-dynamic.tsx` + a mounted-state plain-text projection). Largest
  prod chunk gzips to ~87 KB — matches the spike's ~88 KB estimate.

**Alternatives Considered** (spike record:
a design note (not included) + /spike/hybrid demo):
- **Tiptap** — rejected: lossy markdown round-trip, would introduce a second
  markdown engine alongside remark, and heaviest bundle of the three.
- **Milkdown** — documented fallback: remark-native (best storage-format fit)
  but reaching true WYSIWYG requires a custom node per block type; the
  markdown-directives storage format keeps a wholesale migration path open.
- **Full-Lexical (blocks as Lexical nodes)** — rejected: every new block type
  becomes engine work; the hand-rolled shell keeps a new block to a React
  component + serialize/parse case, with the inline layer a narrow, swappable
  md-in/md-out interface.
- Neither Tiptap nor Milkdown appears in `package.json` — the hybrid shipped
  with no stack change.
