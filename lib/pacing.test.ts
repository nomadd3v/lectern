// Unit tests for pacing.
import { describe, expect, it } from "vitest";
import {
  addDays,
  isIsoDate,
  lessonAccess,
  pacingSummary,
  projectedFinish,
  todayEastern,
  unlockDate,
} from "./pacing";

const std = { start_on: "2026-12-01", pace: "standard" };
const ids = ["a", "b", "c", "d", "e"];

describe("unlockDate", () => {
  it("standard: one lesson a week from day 0", () => {
    expect([0, 1, 2, 3].map((k) => unlockDate(std, k))).toEqual([
      "2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22",
    ]);
  });
  it("null pace with a start date is standard", () => {
    expect(unlockDate({ start_on: "2026-12-01", pace: null }, 1)).toBe("2026-12-08");
  });
  it("intensive: two lessons a week", () => {
    const e = { start_on: "2026-12-01", pace: "intensive" };
    expect([0, 1, 2, 3, 4].map((k) => unlockDate(e, k))).toEqual([
      "2026-12-01", "2026-12-01", "2026-12-08", "2026-12-08", "2026-12-15",
    ]);
  });
  it("unpaced enrollment has no unlock date", () => {
    expect(unlockDate({ start_on: null, pace: null }, 3)).toBeNull();
    expect(unlockDate(null, 0)).toBeNull();
  });
  it("crosses a DST change without drifting", () => {
    expect(addDays("2027-03-08", 7)).toBe("2027-03-15");
    expect(addDays("2026-10-29", 7)).toBe("2026-11-05");
  });
});

describe("lessonAccess", () => {
  it("locks lessons whose date is after today", () => {
    const a = lessonAccess(std, ids, "2026-12-08");
    expect(ids.map((i) => a.get(i)!.locked)).toEqual([false, false, true, true, true]);
    expect(a.get("c")!.unlocksOn).toBe("2026-12-15");
  });
  it("a future start locks everything", () => {
    const a = lessonAccess(std, ids, "2026-11-30");
    expect(ids.every((i) => a.get(i)!.locked)).toBe(true);
  });
  it("a past start date works (backdated)", () => {
    const a = lessonAccess({ start_on: "2026-01-05", pace: null }, ids, "2026-12-01");
    expect(ids.every((i) => !a.get(i)!.locked)).toBe(true);
  });
  it("null start_on leaves everything unlocked", () => {
    const a = lessonAccess({ start_on: null, pace: "intensive" }, ids, "2020-01-01");
    expect(ids.every((i) => !a.get(i)!.locked && a.get(i)!.unlocksOn === null)).toBe(true);
  });
});

describe("projectedFinish", () => {
  it("16 standard lessons finish 16 weeks after the start", () => {
    expect(projectedFinish(std, 16)).toBe(addDays("2026-12-01", 112));
  });
  it("intensive halves it", () => {
    expect(projectedFinish({ start_on: "2026-12-01", pace: "intensive" }, 16)).toBe(addDays("2026-12-01", 56));
  });
  it("is null when unpaced or there are no lessons", () => {
    expect(projectedFinish({ start_on: null, pace: null }, 16)).toBeNull();
    expect(projectedFinish(std, 0)).toBeNull();
  });
  it("is rate based, not 16 hard-coded", () => {
    expect(projectedFinish(std, 8)).toBe("2027-01-26");
  });
});

describe("helpers", () => {
  it("todayEastern uses Anytown time", () => {
    expect(todayEastern(new Date("2026-12-02T03:00:00Z"))).toBe("2026-12-01");
  });
  it("isIsoDate rejects impossible dates", () => {
    expect(isIsoDate("2026-12-01")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("12/01/2026")).toBe(false);
  });
  it("summary line", () => {
    expect(pacingSummary(std, 16, "2026-12-03")).toBe(
      "You started Tue, Dec 1 · one lesson a week · finishes around Tue, Mar 23"
    );
    expect(pacingSummary({ start_on: null, pace: null }, 16, "2026-12-03")).toBeNull();
  });
});
