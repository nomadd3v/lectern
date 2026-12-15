// Unit tests for heading outline.
import { describe, expect, it } from "vitest";
import { createSlugger, extractOutline, inlineText } from "./heading-outline";

describe("extractOutline", () => {
  it("lists h2/h3 with slugs, skipping code fences and deduping", () => {
    const md = [
      "# Title",
      "## The **Gospel** of [John](https://x.test)",
      "```",
      "## not a heading",
      "```",
      "### Notes",
      "## Notes",
      "#### deep",
    ].join("\n");
    expect(extractOutline(md)).toEqual([
      { id: "h-the-gospel-of-john", text: "The Gospel of John", depth: 2 },
      { id: "h-notes", text: "Notes", depth: 3 },
      { id: "h-notes-2", text: "Notes", depth: 2 },
    ]);
  });

  it("slugs rendered text the same way as source text", () => {
    const slug = createSlugger();
    expect(slug(inlineText("The **Gospel** of [John](https://x.test)"))).toBe(
      "h-the-gospel-of-john"
    );
  });
});
