// Unit tests for entitlement.
import { describe, expect, it } from "vitest";
import { applyEntitlement, paidLessonCount, type EntitlementInput } from "./entitlement";
import { instalmentSchedule } from "./pricing";
import { lessonAccess } from "./pacing";

const base: EntitlementInput = { billingEnabled: true, waived: false, tier: "live", rows: [] };
const inst = (n: number, through: number | null = null, status = "paid") => ({
  status,
  plan: "instalment",
  instalment_no: n,
  lessons_through: through,
});

describe("paidLessonCount", () => {
  it("legacy paid row (no plan) = all lessons", () => {
    const rows = [{ status: "paid", plan: null, instalment_no: null, lessons_through: null }];
    expect(paidLessonCount({ ...base, tier: null, rows })).toBe(Infinity);
    expect(paidLessonCount({ ...base, tier: "live", rows })).toBe(Infinity);
  });
  it("waived = all", () => expect(paidLessonCount({ ...base, waived: true })).toBe(Infinity));
  it("unbilled course = all", () =>
    expect(paidLessonCount({ ...base, billingEnabled: false })).toBe(Infinity));
  it("paid in full = all", () => {
    const rows = [{ status: "paid", plan: "full", instalment_no: null, lessons_through: null }];
    expect(paidLessonCount({ ...base, rows })).toBe(Infinity);
  });
  it("n paid installments = 4n lessons", () => {
    expect(paidLessonCount({ ...base, rows: [inst(1)] })).toBe(4);
    expect(paidLessonCount({ ...base, rows: [inst(1), inst(2)] })).toBe(8);
    expect(paidLessonCount({ ...base, rows: [inst(1), inst(2), inst(3)] })).toBe(12);
    expect(paidLessonCount({ ...base, rows: [inst(1), inst(2), inst(3), inst(4)] })).toBe(Infinity);
  });
  it("pending and failed installments do not count", () => {
    expect(paidLessonCount({ ...base, rows: [inst(1), inst(2, null, "pending"), inst(3, null, "failed")] })).toBe(4);
  });
  it("a tier but nothing paid yet = nothing unlocked", () => {
    expect(paidLessonCount({ ...base, rows: [] })).toBe(0);
    expect(paidLessonCount({ ...base, rows: [inst(1, null, "pending")] })).toBe(0);
  });
  it("unpaced legacy enrolment (no tier, no new-model rows) is unaffected, even unpaid", () => {
    expect(paidLessonCount({ ...base, tier: null, rows: [] })).toBe(Infinity);
  });
  it("mid-course joiner: lessons_through from the row wins (5 released = 9, 13, 16)", () => {
    const s = instalmentSchedule("live", 5);
    const row = (i: number) => inst(s[i].instalmentNo, s[i].lessonsThrough);
    expect(paidLessonCount({ ...base, rows: [row(0)] })).toBe(9);
    expect(paidLessonCount({ ...base, rows: [row(0), row(1)] })).toBe(13);
    expect(paidLessonCount({ ...base, rows: [row(0), row(1), row(2)] })).toBe(Infinity);
  });
});

describe("applyEntitlement", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  it("locks lessons past the paid block with reason payment", () => {
    const access = lessonAccess(null, ids, "2027-01-01");
    const out = applyEntitlement(access, ids, 4);
    expect(ids.map((id) => out.get(id)!.locked)).toEqual([false, false, false, false, true, true]);
    expect(out.get("e")!.lockedBy).toBe("payment");
    expect(out.get("a")!.lockedBy).toBeNull();
  });
  it("keeps the date reason when both apply; all lessons when entitled to all", () => {
    const access = lessonAccess({ start_on: "2027-01-01", pace: "standard" }, ids, "2027-01-01");
    const out = applyEntitlement(access, ids, 4);
    expect(out.get("b")!.lockedBy).toBe("date");
    expect(out.get("e")!.lockedBy).toBe("date");
    const all = applyEntitlement(lessonAccess(null, ids, "2027-01-01"), ids, Infinity);
    expect([...all.values()].every((a) => !a.locked)).toBe(true);
  });
});
