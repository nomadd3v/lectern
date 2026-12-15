/**
 * Standalone assertion script for lib/managed-content (guardian + ids).
 * No test runner, no dependencies beyond node:assert — mirrors the spirit
 * of vellum/test/core.test.js's guardian table, adapted for slots with no
 * sentinel tokens or url-typed attrs.
 *
 * Run: npx -y tsx scripts/checks/managed-content-check.ts
 */

import assert from "node:assert/strict";

import { guardian } from "../../lib/managed-content/guardian";
import { slotId } from "../../lib/managed-content/ids";
import type { SlotManifest } from "../../lib/managed-content/types";

let count = 0;
function check(label: string, fn: () => void) {
  fn();
  count++;
}

function manifest(): SlotManifest {
  return [
    { id: slotId("course.title"), path: "course.title", original: "Intro to Hermeneutics", label: "Course title" },
    { id: slotId("course.subtitle"), path: "course.subtitle", original: "A survey of interpretation", label: "Subtitle" },
    { id: slotId("lesson.1.body"), path: "lesson.1.body", original: "Line one.\nLine two.", label: "Lesson 1 body" },
  ];
}

// --- unknown_slot ------------------------------------------------------------

check("rejects unknown_slot", () => {
  const slots = manifest();
  const r = guardian(slots, { deadbeef0000: "hello" });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors[0].code, "unknown_slot");
    assert.equal(r.errors[0].slotId, "deadbeef0000");
  }
});

// --- bad_type ----------------------------------------------------------------

check("rejects bad_type for non-string values", () => {
  const slots = manifest();
  const titleId = slots[0].id;
  const r = guardian(slots, { [titleId]: 42 as unknown as string });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errors[0].code, "bad_type");
});

// --- forbidden_char ------------------------------------------------------------

check("rejects forbidden_char for control characters", () => {
  const slots = manifest();
  const titleId = slots[0].id;
  const r = guardian(slots, { [titleId]: `bad\x01value` });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errors[0].code, "forbidden_char");
});

check("allows newlines and tabs (not forbidden chars)", () => {
  const slots = manifest();
  const bodyId = slots[2].id;
  const r = guardian(slots, { [bodyId]: "Paragraph one.\n\nParagraph two.\tIndented." });
  assert.deepEqual(r, { ok: true });
});

// --- html_not_allowed ------------------------------------------------------------

check("rejects html_not_allowed for a tag opener", () => {
  const slots = manifest();
  const titleId = slots[0].id;
  const r = guardian(slots, { [titleId]: "hi <script>alert(1)</script>" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errors[0].code, "html_not_allowed");
});

check("rejects html_not_allowed for a stray closing tag", () => {
  const slots = manifest();
  const titleId = slots[0].id;
  const r = guardian(slots, { [titleId]: "oops </div>" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errors[0].code, "html_not_allowed");
});

// --- empty_required ------------------------------------------------------------

check("rejects empty_required for whitespace-only value", () => {
  const slots = manifest();
  const titleId = slots[0].id;
  const r = guardian(slots, { [titleId]: "   " });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errors[0].code, "empty_required");
});

// --- too_long ------------------------------------------------------------------

check("rejects too_long for values over 4000 chars", () => {
  const slots = manifest();
  const titleId = slots[0].id;
  const r = guardian(slots, { [titleId]: "a".repeat(4001) });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errors[0].code, "too_long");
});

check("accepts a value at exactly 4000 chars", () => {
  const slots = manifest();
  const titleId = slots[0].id;
  const r = guardian(slots, { [titleId]: "a".repeat(4000) });
  assert.deepEqual(r, { ok: true });
});

// --- clean multi-slot change -----------------------------------------------

check("accepts a clean multi-slot change", () => {
  const slots = manifest();
  const r = guardian(slots, {
    [slots[0].id]: "Intro to Hermeneutics, Revised",
    [slots[1].id]: "An updated survey of interpretation",
    [slots[2].id]: "Line one.\nLine two, edited.",
  });
  assert.deepEqual(r, { ok: true });
});

check("empty changes object is ok", () => {
  const slots = manifest();
  const r = guardian(slots, {});
  assert.deepEqual(r, { ok: true });
});

// --- collects multiple errors at once ---------------------------------------

check("collects an error per bad entry, not just the first", () => {
  const slots = manifest();
  const r = guardian(slots, {
    unknownid0001: "x",
    [slots[0].id]: "   ",
    [slots[1].id]: "bad <b>markup</b>",
  });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.errors.length, 3);
    const codes = r.errors.map((e) => e.code).sort();
    assert.deepEqual(codes, ["empty_required", "html_not_allowed", "unknown_slot"]);
  }
});

// --- purity ------------------------------------------------------------------

check("guardian never mutates the slot manifest", () => {
  const slots = manifest();
  const before = JSON.stringify(slots);
  guardian(slots, { nope: "x", [slots[0].id]: "   " });
  assert.equal(JSON.stringify(slots), before);
});

check("guardian never mutates the changes object", () => {
  const slots = manifest();
  const changes = { [slots[0].id]: "fine value", bogus: "x" };
  const before = JSON.stringify(changes);
  guardian(slots, changes);
  assert.equal(JSON.stringify(changes), before);
});

// --- slotId --------------------------------------------------------------------

check("slotId is deterministic for the same path", () => {
  assert.equal(slotId("course.title"), slotId("course.title"));
});

check("slotId differs for different paths", () => {
  assert.notEqual(slotId("course.title"), slotId("course.subtitle"));
});

check("slotId is 12 lowercase hex characters", () => {
  const id = slotId("lesson.3.body");
  assert.match(id, /^[0-9a-f]{12}$/);
});

console.log(`managed-content-check: ${count} assertions passed`);
