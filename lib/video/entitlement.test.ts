// Unit tests for entitlement.
import { describe, expect, it } from "vitest";
import { decidePlayback, payGateOn, type EntitlementInput } from "./entitlement";

const active = { status: "active", completed_at: null };
const base: EntitlementInput = {
  staff: false,
  enrollment: active,
  billingEnabled: true,
  hasPaidCourseRow: false,
  waived: false,
  payGate: true,
};
const d = (o: Partial<EntitlementInput>) => decidePlayback({ ...base, ...o });

describe("decidePlayback", () => {
  it("allows staff", () => expect(d({ staff: true, enrollment: null })).toEqual({ allowed: true }));
  it("denies view-as-student with no enrollment", () =>
    expect(d({ enrollment: null })).toEqual({ allowed: false, reason: "not-enrolled" }));
  it("denies a dropped enrollment that never completed", () =>
    expect(d({ enrollment: { status: "dropped", completed_at: null } })).toEqual({
      allowed: false,
      reason: "not-enrolled",
    }));
  it("allows alumni (completed) even if archived", () =>
    expect(d({ enrollment: { status: "archived", completed_at: "2026-01-01" } }).allowed).toBe(true));
  it("allows an unbilled course (fee null)", () =>
    expect(d({ billingEnabled: false }).allowed).toBe(true));
  it("allows waived", () => expect(d({ waived: true }).allowed).toBe(true));
  it("allows a paid course row", () => expect(d({ hasPaidCourseRow: true }).allowed).toBe(true));
  it("denies unpaid when the gate is on", () =>
    expect(d({})).toEqual({ allowed: false, reason: "unpaid" }));
  it("allows any active enrollment when the gate is off", () =>
    expect(d({ payGate: false }).allowed).toBe(true));
});

describe("payGateOn", () => {
  it("is on only for the literal 'on'", () => {
    expect(payGateOn({ VIDEO_PAY_GATE: "on" })).toBe(true);
    expect(payGateOn({ VIDEO_PAY_GATE: "1" })).toBe(false);
    expect(payGateOn({})).toBe(false);
  });
});
