// Unit tests for presets.
import { describe, expect, it } from "vitest";
import { ACTIVITY_TYPES, PRESETS, PRESET_KEYS, resolvePreset, worksheetPlan } from "./index.ts";

describe("preset registry", () => {
  it("has the seven built-in presets with unique keys", () => {
    expect(PRESET_KEYS).toEqual([
      "seminary", "bible-college", "young-adults", "youth", "kids-older", "kids-younger", "small-group",
    ]);
    expect(new Set(PRESET_KEYS).size).toBe(PRESETS.length);
  });
  it("resolves first valid key, then the default; ignores unknown keys", () => {
    expect(resolvePreset("youth", "seminary").key).toBe("youth");
    expect(resolvePreset(null, "seminary").key).toBe("seminary");
    expect(resolvePreset("bogus", undefined).key).toBe("bible-college");
    expect(resolvePreset().key).toBe("bible-college");
  });
  for (const p of PRESETS) {
    describe(p.key, () => {
      it("is internally consistent", () => {
        expect(p.quiz.questionCount).toBeGreaterThan(0);
        expect(p.quiz.questionTypes.length).toBeGreaterThan(0);
        for (const a of p.worksheet.activities) {
          expect(ACTIVITY_TYPES).toContain(a.type);
          expect(a.items).toBeGreaterThan(0);
        }
        const plan = worksheetPlan(p);
        expect(plan.length).toBeGreaterThanOrEqual(5);
        // include toggles are honoured
        const types = plan.map((a) => a.type);
        if (!p.include.scriptureLookups) expect(types).not.toContain("scripture_lookup");
        if (!p.include.memoryVerse) expect(types).not.toContain("memory_verse");
        if (!p.include.discussion) expect(types).not.toContain("discussion");
        if (!p.include.prayer) expect(types).not.toContain("prayer");
        // and a toggle that is on has its activity configured
        if (p.include.memoryVerse) expect(types).toContain("memory_verse");
        if (p.include.prayer) expect(types).toContain("prayer");
      });
    });
  }
  it("worksheet length scales with the preset", () => {
    const n = (k: string): number =>
      worksheetPlan(resolvePreset(k)).reduce((s, a) => s + a.items, 0);
    expect(n("kids-younger")).toBeLessThan(n("kids-older"));
    expect(n("kids-younger")).toBeLessThan(n("youth"));
    expect(n("kids-younger")).toBeLessThan(n("seminary"));
    const essay = (k: string): number => resolvePreset(k).worksheet.essayWords;
    expect(essay("seminary")).toBeGreaterThan(essay("bible-college"));
    expect(essay("bible-college")).toBeGreaterThan(essay("youth"));
    expect(essay("kids-younger")).toBe(0);
    expect(resolvePreset("kids-younger").worksheet.leaderRead).toBe(true);
  });
  it("core code carries no seminary wording: only the seminary preset mentions it", () => {
    for (const p of PRESETS.filter((x) => x.key !== "seminary"))
      expect(JSON.stringify(p).toLowerCase()).not.toContain("seminary");
  });
});
