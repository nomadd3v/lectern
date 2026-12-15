// Unit tests for pricing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  adminFeePerInstalmentCents,
  fullCents,
  instalmentCents,
  instalmentSchedule,
  instalmentTotalCents,
  liveJoinAllowed,
  liveWeeksReleased,
  nextCharge,
  perWeekCents,
  priceSummary,
} from "./pricing";

describe("price sheet", () => {
  it("Live is $280 in full or 4 x $75 ($300)", () => {
    expect(fullCents("live")).toBe(28_000);
    expect(instalmentCents("live")).toBe(7_500);
    expect(instalmentTotalCents("live")).toBe(30_000);
  });
  it("Recorded is $175 in full or 4 x $50 ($200)", () => {
    expect(fullCents("recorded")).toBe(17_500);
    expect(instalmentCents("recorded")).toBe(5_000);
    expect(instalmentTotalCents("recorded")).toBe(20_000);
  });
  it("administrator's fee per installment is 500 on both tiers", () => {
    expect(adminFeePerInstalmentCents("live")).toBe(500);
    expect(adminFeePerInstalmentCents("recorded")).toBe(500);
  });
  it("per-week price when joining mid-course", () => {
    expect(perWeekCents("live", "full")).toBe(1_750);
    expect(perWeekCents("live", "instalment")).toBe(1_875);
  });
  it("summary text", () => {
    expect(priceSummary("live")).toBe("$280 in full, or 4 payments of $75");
    expect(priceSummary("recorded")).toBe("$175 in full, or 4 payments of $50");
  });
  it("migration 048 restates the same amounts in its insert guard", () => {
    const sql = readFileSync(
      new URL("../supabase/migrations/048_lectern_tiers_and_instalments.sql", import.meta.url),
      "utf8"
    );
    expect(sql).toContain(
      `full_cents := ${fullCents("live")}; inst_total := ${instalmentTotalCents("live")}; premium := ${
        adminFeePerInstalmentCents("live") * 4
      };`
    );
    expect(sql).toContain(
      `full_cents := ${fullCents("recorded")}; inst_total := ${instalmentTotalCents("recorded")}; premium := ${
        adminFeePerInstalmentCents("recorded") * 4
      };`
    );
  });
});

describe("instalmentSchedule: standard", () => {
  it("Live: four blocks of $75 unlocking 4/8/12/16 lessons, $5 fee each", () => {
    const s = instalmentSchedule("live", null);
    expect(s.map((x) => x.amountCents)).toEqual([7500, 7500, 7500, 7500]);
    expect(s.map((x) => x.lessonsThrough)).toEqual([4, 8, 12, 16]);
    expect(s.map((x) => x.adminFeeCents)).toEqual([500, 500, 500, 500]);
  });
  it("Recorded: four blocks of $50, $5 fee each, never prorated", () => {
    for (const released of [null, 0, 5, 6]) {
      const s = instalmentSchedule("recorded", released);
      expect(s.map((x) => x.amountCents)).toEqual([5000, 5000, 5000, 5000]);
      expect(s.map((x) => x.adminFeeCents)).toEqual([500, 500, 500, 500]);
    }
  });
});

describe("instalmentSchedule: Live mid-course joiner", () => {
  it("fewer than 4 released: no proration (boundary 3)", () => {
    for (const r of [0, 1, 2, 3]) {
      const s = instalmentSchedule("live", r);
      expect(s.map((x) => x.amountCents)).toEqual([7500, 7500, 7500, 7500]);
      expect(s.map((x) => x.lessonsThrough)).toEqual([4, 8, 12, 16]);
    }
  });
  it("exactly 4 released: prorated (boundary 4) — 8 weeks at $18.75, then 2 blocks", () => {
    const s = instalmentSchedule("live", 4);
    expect(s.map((x) => x.amountCents)).toEqual([15_000, 7_500, 7_500]);
    expect(s.map((x) => x.lessonsThrough)).toEqual([8, 12, 16]);
  });
  it("5 released: 9 weeks, then a block, then the 3 weeks left", () => {
    const s = instalmentSchedule("live", 5);
    expect(s.map((x) => x.amountCents)).toEqual([16_875, 7_500, 5_625]);
    expect(s.map((x) => x.lessonsThrough)).toEqual([9, 13, 16]);
  });
  it("6 released: 10 weeks, a block, then the 2 weeks left", () => {
    const s = instalmentSchedule("live", 6);
    expect(s.map((x) => x.amountCents)).toEqual([18_750, 7_500, 3_750]);
    expect(s.map((x) => x.lessonsThrough)).toEqual([10, 14, 16]);
  });
  it("totals $300 and the administrator's fee totals $20 for every joiner week", () => {
    for (const r of [0, 1, 2, 3, 4, 5, 6]) {
      const s = instalmentSchedule("live", r);
      expect(s.reduce((a, x) => a + x.amountCents, 0)).toBe(30_000);
      expect(s.reduce((a, x) => a + x.adminFeeCents, 0)).toBe(2_000);
      expect(s.length).toBeLessThanOrEqual(4);
      expect(s.map((x) => x.instalmentNo)).toEqual(s.map((_, i) => i + 1));
    }
  });
  it("pay-in-full joiners simply pay $280", () => {
    const c = nextCharge({ tier: "live", plan: "full", releasedWeeks: 6, paidNos: [] });
    expect(c?.amountCents).toBe(28_000);
    expect(c?.instalmentNo).toBeNull();
    expect(c?.adminFeeCents).toBe(0);
  });
});

describe("nextCharge", () => {
  it("installment: first unpaid number in the schedule; null when all paid", () => {
    expect(nextCharge({ tier: "live", plan: "instalment", releasedWeeks: null, paidNos: [] })?.instalmentNo).toBe(1);
    const second = nextCharge({ tier: "live", plan: "instalment", releasedWeeks: null, paidNos: [1] });
    expect(second).toMatchObject({ instalmentNo: 2, amountCents: 7500, lessonsThrough: 8, adminFeeCents: 500 });
    expect(nextCharge({ tier: "recorded", plan: "instalment", releasedWeeks: null, paidNos: [1, 2, 3, 4] })).toBeNull();
  });
  it("paying the rest early is the same remaining amounts, no discount", () => {
    const rest = [2, 3, 4].map((n) =>
      nextCharge({ tier: "live", plan: "instalment", releasedWeeks: null, paidNos: [1, 2, 3, 4].filter((x) => x < n) })
    );
    expect(rest.map((c) => c?.amountCents)).toEqual([7500, 7500, 7500]);
  });
});

describe("liveWeeksReleased and the join cut-off", () => {
  const start = "2027-01-04";
  it("null without a start date (no proration, no cut-off)", () => {
    expect(liveWeeksReleased(null, "2027-02-01")).toBeNull();
    expect(liveJoinAllowed(null)).toBe(true);
  });
  it("0 before the start, week 1 on days 0-6, week 2 on day 7", () => {
    expect(liveWeeksReleased(start, "2027-01-03")).toBe(0);
    expect(liveWeeksReleased(start, "2027-01-04")).toBe(1);
    expect(liveWeeksReleased(start, "2027-01-10")).toBe(1);
    expect(liveWeeksReleased(start, "2027-01-11")).toBe(2);
  });
  it("join allowed through the end of week 6, closed from day 42", () => {
    expect(liveJoinAllowed(liveWeeksReleased(start, "2027-02-14"))).toBe(true); // day 41, week 6
    expect(liveWeeksReleased(start, "2027-02-14")).toBe(6);
    expect(liveJoinAllowed(liveWeeksReleased(start, "2027-02-15"))).toBe(false); // day 42, week 7
  });
  it("caps at 16", () => {
    expect(liveWeeksReleased(start, "2028-01-04")).toBe(16);
  });
});
