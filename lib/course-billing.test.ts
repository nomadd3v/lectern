// Unit tests for course billing.
import { describe, expect, it } from "vitest";
import { checkoutState } from "@/lib/course-billing";
import { liveOpen, liveOpensAt } from "@/lib/pricing";

const base = { enrollmentTier: null, startsOn: null };

describe("Live opens with the March 2027 semester", () => {
  it("defaults to 2027-03-01 and ignores malformed overrides", () => {
    expect(liveOpensAt(undefined)).toBe("2027-03-01");
    expect(liveOpensAt("soon")).toBe("2027-03-01");
    expect(liveOpensAt("2027-02-15")).toBe("2027-02-15");
  });

  it("is closed before and open on the opening day", () => {
    expect(liveOpen("2026-12-10", "2027-03-01")).toBe(false);
    expect(liveOpen("2027-02-28", "2027-03-01")).toBe(false);
    expect(liveOpen("2027-03-01", "2027-03-01")).toBe(true);
  });

  it("offers only Recorded to a new buyer before Live opens", () => {
    const s = checkoutState({ ...base, rows: [], today: "2026-12-10" });
    expect(s.liveNotOpen).toBe(true);
    expect(s.options.length).toBeGreaterThan(0);
    expect(s.options.every((o) => o.tier === "recorded")).toBe(true);
  });

  it("offers both tiers once Live opens", () => {
    const s = checkoutState({ ...base, rows: [], today: "2027-03-01" });
    expect(s.liveNotOpen).toBe(false);
    expect(new Set(s.options.map((o) => o.tier))).toEqual(new Set(["live", "recorded"]));
  });

  it("leaves a student already paying Live installments untouched", () => {
    const rows = [
      { status: "paid", tier: "live", plan: "instalment", instalment_no: 1, lessons_through: 4 },
    ];
    const s = checkoutState({ rows, enrollmentTier: "live", startsOn: null, today: "2026-12-10" });
    expect(s.locked).toEqual({ tier: "live", plan: "instalment" });
    expect(s.options).toHaveLength(1);
    expect(s.options[0].tier).toBe("live");
    expect(s.options[0].instalmentNo).toBe(2);
  });
});
