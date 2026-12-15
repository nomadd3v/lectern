// QA sweep 2026-12-10 regression guards over the source tree.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}
const SRC = [...files("app"), ...files("components")];

describe("mobile grids", () => {
  // A grid with only sm:/md:/lg: columns has an implicit `auto` track on phones, sized to its widest
  // min-content: one truncated (nowrap) course title pushed /courses to 455px and the course home to
  // 523px at a 390px viewport. A base grid-cols-1 (minmax(0,1fr) in Tailwind 4) keeps it on screen.
  it("every responsive grid declares a base column", () => {
    const bad: string[] = [];
    for (const f of SRC) {
      for (const m of readFileSync(f, "utf8").matchAll(/className="([^"]*)"/g)) {
        const t = m[1].split(/\s+/);
        if (t.includes("grid") && t.some((x) => /^(sm|md|lg|xl|2xl):grid-cols/.test(x)) && !t.some((x) => x.startsWith("grid-cols-"))) bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("client components format dates in a fixed zone", () => {
  // Locale formatting with no timeZone renders differently on the server (UTC) and in the browser,
  // which throws React hydration error #418 (seen on the lesson notes and worksheet pages).
  it("no zone-less toLocale*String in client components", () => {
    const bad: string[] = [];
    for (const f of SRC) {
      const s = readFileSync(f, "utf8");
      if (!/^\s*["']use client["']/m.test(s.slice(0, 200))) continue;
      for (const line of s.split("\n")) {
        if (/toLocale(Date|Time)?String\(/.test(line) && !/timeZone/.test(line)) bad.push(`${f}: ${line.trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("copy", () => {
  // The program awards per-course certificates, not a degree.
  it("the demo course seed does not mention a degree program", () => {
    expect(readFileSync("scripts/seed-demo-course.mjs", "utf8")).not.toMatch(/degree program/i);
  });
});
