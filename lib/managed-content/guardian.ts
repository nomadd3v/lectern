/**
 * The Guardian — a deterministic, AI-free validator. The content security
 * boundary for managed content. Pure: no I/O, never calls a model, never
 * mutates its inputs.
 *
 * Ported from Vellum's guardian (src/guardian.js) — adapted for slots
 * discovered by walking a React element tree rather than an HTML document.
 * There are no sentinel tokens here (Vellum used them to mark slot
 * boundaries inside a serialized HTML template; this adaptation never
 * serializes to HTML strings, so there is nothing for a value to forge),
 * and every slot in this spike is plain text and required — no url-typed
 * attr slots yet.
 */

import type { GuardianCode, GuardianResult, SlotManifest } from "./types";

// Control chars that have no business in editable text. Tab (\t) and
// newline (\n) are deliberately excluded — multi-paragraph text is legit.
const CONTROL_CHAR = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

// An HTML tag opener — plain-text slots may not contain markup at all;
// escaping happens at render time via React, but markup itself is rejected
// outright per Vellum doctrine.
const HTML_TAG_OPENER = /<[a-zA-Z!/]/;

const MAX_LENGTH = 4000;

/**
 * Validate a proposed set of slot changes against a slot manifest.
 * Collects every error found — does not stop at the first rejection — and
 * never mutates `slots` or `changes`.
 */
export function guardian(slots: SlotManifest, changes: Record<string, unknown>): GuardianResult {
  const byId = new Map(slots.map((slot) => [slot.id, slot]));
  const errors: { slotId: string; code: GuardianCode; message: string }[] = [];
  const reject = (slotId: string, code: GuardianCode, message: string) => {
    errors.push({ slotId, code, message });
  };

  for (const [id, value] of Object.entries(changes)) {
    const slot = byId.get(id);
    if (!slot) {
      reject(id, "unknown_slot", "No such slot on this page.");
      continue;
    }

    if (typeof value !== "string") {
      reject(id, "bad_type", "Value must be a string.");
      continue;
    }

    if (CONTROL_CHAR.test(value)) {
      reject(id, "forbidden_char", "Value contains a forbidden control character.");
      continue;
    }

    if (HTML_TAG_OPENER.test(value)) {
      reject(id, "html_not_allowed", "Plain-text slot cannot contain markup.");
      continue;
    }

    if (value.trim() === "") {
      reject(id, "empty_required", "This slot is required and cannot be emptied.");
      continue;
    }

    if (value.length > MAX_LENGTH) {
      reject(id, "too_long", `Value exceeds the ${MAX_LENGTH}-character limit.`);
      continue;
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}
