// Unit tests for preprocess chunks.
import { describe, expect, it } from "vitest";
import { designChunks, splitAtBoundaries } from "./preprocess.ts";
import { MAX_VERBATIM_WORDS, verbatimWords } from "./worksheet.ts";

describe("splitAtBoundaries", () => {
  const quote =
    "They were always willing to stop at the village window and look at the children.";
  it("never cuts mid-word and loses nothing", () => {
    const text = Array.from({ length: 60 }, (_, i) => `Paragraph ${i}. ${quote}`).join("\n\n");
    const parts = splitAtBoundaries(text, 500);
    expect(parts.join("")).toBe(text);
    for (const p of parts.slice(0, -1)) {
      expect(p.length).toBeLessThanOrEqual(500);
      expect(p.trimEnd()).toMatch(/[.]$/);
    }
    for (const p of parts) expect(p.trimStart()).toMatch(/^(Paragraph|They)/);
  });
  it("falls back to sentences, then spaces, in one giant paragraph", () => {
    const text = Array.from({ length: 80 }, () => quote).join(" ");
    const parts = splitAtBoundaries(text, 400);
    expect(parts.join("")).toBe(text);
    for (const p of parts) expect(p.trimStart()).toMatch(/^They were/);
  });
  it("designChunks keeps a block quote's opening with its chunk", () => {
    const body = "x ".repeat(3000);
    const text = `${body}\n\n> "They were always willing to stop"\n\n${body}`;
    const chunks = designChunks(text);
    expect(chunks.join("")).toBe(text);
    expect(chunks.some((c) => c.includes('"They were always willing to stop"'))).toBe(true);
  });
});

describe("quote budget", () => {
  const src = "the goal of preaching is the glory of god reflected in the glad submission of the human heart and nothing less will do".repeat(1);
  it("flags verbatim copying, passes paraphrase", () => {
    expect(verbatimWords("The goal of preaching is the glory of God reflected in the glad submission of the human heart", src)).toBeGreaterThan(MAX_VERBATIM_WORDS / 4);
    expect(verbatimWords("Why does Piper say preaching exists for God's glory rather than listeners' comfort?", src)).toBe(0);
  });
});
