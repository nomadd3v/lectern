// Unit tests for extract pdf.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { stripRunningHeads, extractPdf } = await import("./extract-pdf");

describe("stripRunningHeads", () => {
  const pages = [
    "25\n1 The Goal of Preaching\nIn September 1966 I was a junior at Wheaton.\nSecond line of prose.",
    "26 Why God Should Be Supreme in Preaching\nThey were always willing to stop at the village window.\nmore prose",
    "The Goal of Preaching 27\nThe next page has its own words and continues the thought.\nend",
    "28 Why God Should Be Supreme in Preaching\nAnother paragraph of real content here.\n29",
    "The Goal of Preaching 29\nFinal page words.\nlast",
  ];
  it("drops alternating running heads and bare folios, keeps prose", () => {
    const out = stripRunningHeads(pages).join("\n");
    expect(out).not.toMatch(/Why God Should Be Supreme/);
    expect(out).not.toMatch(/The Goal of Preaching 2/);
    expect(out).not.toMatch(/^29$/m);
    expect(out).toContain("In September 1966 I was a junior at Wheaton.");
    expect(out).toContain("willing to stop at the village window");
  });
  it("leaves a 2-page document alone apart from bare page numbers", () => {
    const out = stripRunningHeads(["Title line here\nbody\n3", "Title line here\nmore"]);
    expect(out[0]).toContain("Title line here");
    expect(out[0]).not.toMatch(/^3$/m);
  });
});

// Real-PDF smoke: only when the scratch dir exists (not in CI).
const DIR = "/tmp/pdfs-in/";
describe.skipIf(!existsSync(`${DIR}piper-ch1-goal-of-preaching.pdf`))("real PDFs", () => {
  it("Piper ch.1: no running heads, quote opening intact", async () => {
    const { markdown } = await extractPdf(
      readFileSync(`${DIR}piper-ch1-goal-of-preaching.pdf`)
    );
    expect(markdown).not.toMatch(/Why God Should Be Supreme in Preaching/);
    expect(markdown).not.toMatch(/^The Goal of Preaching \d+$/m);
    expect(markdown.length).toBeGreaterThan(10_000);
  });
});
