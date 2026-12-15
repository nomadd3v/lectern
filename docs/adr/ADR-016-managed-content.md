# ADR-016 — Managed content: in-place page-copy editing

**Status:** Accepted (2026-07-24). Spiked on feat/managed-content, verified
live end-to-end, inserted with the AI chat lane.

## Context

A non-technical admin (the client) should be able to change the *text* of any page —
member-facing or customer-facing — without touching code, with every previous
copy automatically backed up. Fonts, colors, and layout must be unchangeable
by construction. This is the Vellum engine's pitch (frozen template + editable
text slots + a pure validator + immutable versions), white-labeled per the owner's
study (`a design note (not included)`), but adapted: the LMS's pages
are our own React routes, not third-party HTML — so there is no HTML ingest,
no sentinel tokens, and no snapshot serving at all.

## Decision

**Slots come from the page's own JSX.** A per-page factory
(`lib/managed-content/pages/<slug>.tsx`) returns the page's static copy
subtree. `applyManagedContent` (`lib/managed-content/walk.tsx`) walks that
element tree: literal string children become editable slots with **structural
ids** (`sha256(path)[0:12]` — path-derived, never content-derived, so editing
text never moves its id: Vellum ADR-001's doctrine). Function components are
descended via `props.children` only, never invoked — text inside a component's
implementation stays frozen. Dynamic regions ride in a `<Slot node={…}>`
wrapper the walker never touches. The registry
(`lib/managed-content/registry.ts`) is the single source of truth: the same
factory feeds both the page render and the slot manifest, so they cannot
drift.

**The guardian is the write boundary.** `guardian(slots, changes)`
(`lib/managed-content/guardian.ts`) is pure, deterministic, and AI-free:
unknown_slot / bad_type / forbidden_char / html_not_allowed / empty_required /
too_long. Every write path — human click-edit AND AI proposal — funnels
through it inside an admin-gated server action, all-or-nothing. Slots are
plain text only; React escapes at render, so a value can never become markup.

**Every save IS the backup (ADR-002-aligned).** `managed_pages` holds HEAD
content ({slotId: text}); every save appends to `managed_page_versions`
(migrations 021/022) — append-only enforced structurally (no UPDATE/DELETE
policy) *and* by grant revoke. Rollback copies an old version forward as a
NEW version; history is never mutated. No soft_delete branch: pages are never
deleted in v1.

**Read/write split for customer-facing pages (022):** `managed_pages` SELECT
is public — the HEAD map IS the public page copy — with an explicit
`grant select to anon` (001's default privileges only cover `authenticated`;
the open policy alone silently served fallbacks — verified live). Writes and
version history stay admin-only.

**Edit mode = `?mc=edit`,** server-verified admin (+ not viewing-as-student)
on every request — the URL is never trusted alone. Pages whose customer states
a signed-in admin can't naturally reach (e.g. `/apply`'s signed-out branches)
render a **preview-as-visitor** in edit mode: the customer-facing states
stacked, arming one slug at a time (`?mcs=<slug>`) so the editor's single-slug
save path holds. `/admin/pages` lists every managed surface.

**AI chat lane (Vellum ADR-003 doctrine: proposer, never writer).**
`proposeSlotChanges` joins the `AiProvider` seam (ADR-007) — simulated /
claude-cli / anthropic lanes share the prompt via `lib/ai/model-tasks.ts`. The
model returns `{reply, changes[]}` against existing slot ids; the action runs
the SAME guardian as human edits, applies all-or-nothing, and saves as a
normal version (`AI: <message>`) — AI edits roll back exactly like human
edits. The SimulatedProvider understands a deterministic
`change "<current>" to "<new>"` grammar so the lane demos keyless and
e2e-tests deterministically.

## Consequences

- Adding a page ≈ 10 lines: extract static copy to a factory, register the
  slug, wrap with `<ManagedContent>`. New managed pages must follow the
  "static literals as children, dynamic via `<Slot>`" convention.
- Copy edited in the DB shadows the JSX literal; the literal remains the
  fallback (missing row / read error → hardcoded defaults, never a failed
  page).
- Conditional strings register in the manifest but only render in their
  branch — the editor bar counts marked DOM spans ("N editable texts on this
  view"), not the manifest.
- Restructuring a factory's JSX can re-path slots (re-ingest drift,
  Vellum ADR-001's known limitation) — saved content keys to old ids and
  silently falls back to the new literals. Acceptable: history preserves the
  text; re-enter it after a restructure.
- Two-write saves (HEAD upsert + version insert) are not atomic; guardian
  gating means the non-atomic window can only lose the backup row, never
  apply an invalid change. Revisit with an RPC only if it ever bites.
