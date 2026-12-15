// Unit tests for course load copy.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ATTENDANCE_RULE, CORE_PROGRAMME, READING_ADVISORY } from "./program";
import { APPLICATION_AGREEMENTS } from "./applications-fields";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

/**
 * Course load, as reset 2026-12-08: 16 weeks per course, one two-hour live class a week
 * (in the room or on Zoom, every class recorded), 2 to 4 hours of reading
 * outside it. Core order: Hermeneutics, Homiletics, Church History, Old Testament Survey,
 * New Testament Survey. Every place the site states these must agree.
 */
describe("course load copy", () => {
  it("the core programme is five courses in the owner's order, 16 weeks each", () => {
    expect(CORE_PROGRAMME.map((c) => c.title)).toEqual([
      "Hermeneutics",
      "Homiletics",
      "Church History",
      "Old Testament Survey",
      "New Testament Survey",
    ]);
    for (const c of CORE_PROGRAMME) expect(c.length).toContain("16 weeks");
  });

  it("the application commitment checkbox states the live class + 2-4 hours", () => {
    const label = APPLICATION_AGREEMENTS.find((a) => a.key === "commitment")!.label;
    expect(label).toContain("two-hour live class each week");
    expect(label).toContain("2–4 hours of reading");
  });

  it("attendance uses the exact owner line", () => {
    expect(ATTENDANCE_RULE).toContain("If you expect to miss more than three, talk to your instructor first.");
  });

  const SITE_FILES = [
    "app/page.tsx",
    "app/program/page.tsx",
    "lib/applications-fields.ts",
    "lib/program.ts",
    "lib/email.ts",
  ];
  it.each(SITE_FILES)("%s carries none of the retired figures or claims", (f) => {
    // The LEGACY_REGISTRATION_FEE block deliberately keeps the old terms for display only.
    const src = read(f).replace(/\s+/g, " ").replace(/LEGACY\. Applicants.*$/, "");
    expect(src).not.toMatch(/6\s*(?:–|-|to)\s*9 hours|six to nine|three hours a week|\d+ weekly sessions/i);
    expect(src).not.toMatch(/8-week|10-week|8 weeks per|10 weeks per|\$240 per|\$99 (?:yearly|annual|registration fee)|extra credit|Costelo|Year One/i);
    expect(src).not.toMatch(/\b(?:January|February|March|April|June|July|August|September|October|November|December) \d{1,2}\b|Spring 20|Fall 20|Summer 20/);
  });

  it("states an education advisory, never a requirement", () => {
    expect(READING_ADVISORY).toBe(
      "No diploma is required. Some of the reading is advanced and may be difficult without a high-school reading level.",
    );
    for (const f of ["app/page.tsx", "app/program/page.tsx", "app/apply/page.tsx", "lib/program.ts"]) {
      const src = read(f).replace(/\s+/g, " ");
      expect(src).not.toMatch(/requires only a high school|HS diploma or GED|diploma or GED admits|GED (?:is )?required/i);
    }
  });

  it("landing and program page state the figures", () => {
    const landing = read("app/page.tsx").replace(/\s+/g, " ");
    const program = read("app/program/page.tsx").replace(/\s+/g, " ");
    expect(landing).toContain("2–4 hours of reading a week");
    expect(landing).toContain("roughly 2 to 4 hours a week outside of class");
    expect(program).toContain("two to four hours of reading a week");
    expect(program).toContain("one two-hour live class a week");
  });
});
