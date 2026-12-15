// Unit tests for grades.
import { describe, expect, it } from "vitest";
import {
  bestQuizPct,
  categoryResults,
  courseAverage,
  courseGrade,
  fmtGrade,
  fmtPct,
  letterFor,
  passStatus,
  UNCATEGORIZED_ID,
  weightTotal,
  type GradeCategory,
  type GradedItem,
} from "./grades";

function item(
  id: string,
  pct: number | null,
  categoryId: string | null = null
): GradedItem {
  return { id, kind: "assignment", title: id, pct, detail: "", categoryId };
}

const cats: GradeCategory[] = [
  { id: "hw", name: "Homework", weight: 40, sortOrder: 1 },
  { id: "mid", name: "Midterm", weight: 30, sortOrder: 2 },
  { id: "final", name: "Final Exam", weight: 30, sortOrder: 3 },
];

describe("bestQuizPct", () => {
  it("is null with no attempts", () => {
    expect(bestQuizPct([])).toBeNull();
  });
  it("takes the best attempt and guards a zero total", () => {
    expect(
      bestQuizPct([
        { score: 3, total: 10 },
        { score: 8, total: 10 },
        { score: 5, total: 0 },
      ])
    ).toBe(0.8);
  });
});

describe("courseAverage", () => {
  it("ignores ungraded items instead of counting them as zero", () => {
    expect(courseAverage([item("a", 1), item("b", 0.5), item("c", null)])).toBe(
      0.75
    );
  });
  it("is null when nothing is graded", () => {
    expect(courseAverage([item("a", null)])).toBeNull();
    expect(courseAverage([])).toBeNull();
  });
});

describe("courseGrade", () => {
  it("equals courseAverage when there are no categories (v1 rule)", () => {
    const items = [item("a", 0.9), item("b", 0.7, "hw")];
    expect(courseGrade(items, [])).toBe(courseAverage(items));
  });
  it("weights categories", () => {
    const items = [item("a", 1, "hw"), item("b", 0.5, "mid"), item("c", 0, "final")];
    expect(courseGrade(items, cats)).toBeCloseTo(0.4 * 1 + 0.3 * 0.5 + 0.3 * 0);
  });
  it("renormalizes over categories that have a graded item", () => {
    // Final not yet taken: grade so far is over hw (40) + mid (30).
    const items = [item("a", 1, "hw"), item("b", 0.5, "mid")];
    expect(courseGrade(items, cats)).toBeCloseTo((40 * 1 + 30 * 0.5) / 70);
  });
  it("never counts uncategorized or orphaned items in weighted mode", () => {
    const items = [item("a", 1, "hw"), item("z", 0, null), item("y", 0, "deleted")];
    expect(courseGrade(items, cats)).toBe(1);
    const results = categoryResults(items, cats);
    const orphans = results.find((r) => r.id === UNCATEGORIZED_ID);
    expect(orphans?.items.map((i) => i.id)).toEqual(["z", "y"]);
    expect(orphans?.effectiveWeight).toBeNull();
  });
  it("is null when no category has a graded item", () => {
    expect(courseGrade([item("a", null, "hw")], cats)).toBeNull();
  });
});

describe("weightTotal", () => {
  it("sums percentage points", () => {
    expect(weightTotal(cats)).toBe(100);
  });
});

describe("letter grades", () => {
  it("rounds before banding so the letter matches the displayed percent", () => {
    expect(fmtPct(0.896)).toBe("90%");
    expect(letterFor(0.896)).toBe("A-");
    expect(letterFor(0.894)).toBe("B+");
  });
  it("covers the band edges and null", () => {
    expect(letterFor(0.94)).toBe("A");
    expect(letterFor(0.7)).toBe("C-");
    expect(letterFor(0.69)).toBe("F");
    expect(letterFor(null)).toBeNull();
    expect(letterFor(0.9, [])).toBeNull();
  });
  it("formats the paired grade", () => {
    expect(fmtGrade(0.88)).toBe("88% · B+");
    expect(fmtGrade(null)).toBe("—");
  });
});

describe("passStatus", () => {
  it("passes at exactly the threshold with required items in", () => {
    expect(passStatus(0.7, 70, [{ title: "Final paper", submitted: true }])).toEqual({ passing: true, reasons: [] });
  });
  it("fails below threshold and says why", () => {
    const r = passStatus(0.64, 70, []);
    expect(r.passing).toBe(false);
    expect(r.reasons).toEqual(["grade 64% < 70%"]);
  });
  it("fails on missing required items even with a high grade", () => {
    const r = passStatus(0.95, 70, [{ title: "Final paper", submitted: false }, { title: "Final test", submitted: true }]);
    expect(r.passing).toBe(false);
    expect(r.reasons).toEqual(["missing: Final paper"]);
  });
  it("never passes with no graded work", () => {
    expect(passStatus(null, 0, []).passing).toBe(false);
  });
});
