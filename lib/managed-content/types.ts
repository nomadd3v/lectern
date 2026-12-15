/**
 * Shared types for the managed-content "Guardian" pipeline (ported from
 * Vellum — see the sibling project (src/ids.js +
 * src/guardian.js — adapted for a React-element-tree source instead of
 * HTML strings, and with no sentinel tokens).
 *
 * A page's editable text is decomposed into "slots": stable-ID'd strings
 * discovered by walking a React element tree. Every proposed edit (human or
 * AI) is checked against the slot manifest by `guardian()` before it's
 * allowed to land — a pure, deterministic, AI-free validator.
 */

/** One editable slot discovered when walking a page's element tree. */
export type SlotDef = {
  /** Stable id derived from the slot's structural path (see ids.ts). */
  id: string;
  /** Structural path the id was derived from (e.g. "course.title"). */
  path: string;
  /** The slot's current/default text value. */
  original: string;
  /** Human-readable label for the editor UI (e.g. "Course title"). */
  label: string;
};

/** The full set of editable slots for a page. */
export type SlotManifest = SlotDef[];

/** One rejection reported by the guardian for a single proposed change. */
export type GuardianError = {
  slotId: string;
  code: GuardianCode;
  message: string;
};

/** Reasons the guardian can reject a proposed change. */
export type GuardianCode =
  | "unknown_slot"
  | "bad_type"
  | "forbidden_char"
  | "html_not_allowed"
  | "empty_required"
  | "too_long";

/** Result of running a proposed change set through the guardian. */
export type GuardianResult = { ok: true } | { ok: false; errors: GuardianError[] };
