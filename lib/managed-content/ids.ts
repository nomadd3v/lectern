/**
 * Slot identity. Ported from Vellum's structural-identity doctrine
 * (ADR-001, Decision 1) — a slot's id derives from its structural PATH,
 * never its content, so editing a value never moves its id. Server-side
 * only (uses node:crypto).
 */

import { createHash } from "node:crypto";

/**
 * Structural slot id: the first 12 hex chars of sha256(path).
 * Deliberately excludes the slot's value so editing content never changes
 * its id — the manifest and any stored change set stay addressable across
 * edits.
 */
export function slotId(path: string): string {
  return createHash("sha256").update(path).digest("hex").slice(0, 12);
}
