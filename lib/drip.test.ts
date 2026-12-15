// Unit tests for drip.
import { describe, expect, it } from "vitest";
import {
  GRACE_DAYS, dripEnabled, dripSince, dueAt, firstName, oldestRelevantLead,
  signUnsubscribeToken, stepToSend, verifyUnsubscribeToken,
} from "./drip";

const D = 86_400_000;
const created = new Date("2026-12-01T12:00:00Z");
const since = new Date("2026-11-30T00:00:00Z");
const at = (days: number) => new Date(created.getTime() + days * D);
const none = new Set<number>();

describe("flags", () => {
  it("is off unless DRIP_ENABLED is 1 or true", () => {
    expect(dripEnabled({})).toBe(false);
    expect(dripEnabled({ DRIP_ENABLED: "" })).toBe(false);
    expect(dripEnabled({ DRIP_ENABLED: "0" })).toBe(false);
    expect(dripEnabled({ DRIP_ENABLED: "yes" })).toBe(false);
    expect(dripEnabled({ DRIP_ENABLED: "1" })).toBe(true);
    expect(dripEnabled({ DRIP_ENABLED: " TRUE " })).toBe(true);
  });
  it("DRIP_SINCE must be a real date", () => {
    expect(dripSince({})).toBeNull();
    expect(dripSince({ DRIP_SINCE: "soon" })).toBeNull();
    expect(dripSince({ DRIP_SINCE: "2026-12-04" })?.toISOString()).toBe("2026-12-04T00:00:00.000Z");
  });
});

describe("stepToSend", () => {
  const pick = (days: number, sent: number[] = []) =>
    stepToSend({ createdAt: created, now: at(days), since, sent: new Set(sent) });

  it("sends nothing before day 7", () => {
    expect(pick(0)).toBeNull();
    expect(pick(6.99)).toBeNull();
  });
  it("sends step 1 on day 7, 2 on day 14, 3 on day 21", () => {
    expect(pick(7)).toBe(1);
    expect(pick(14, [1])).toBe(2);
    expect(pick(21, [1, 2])).toBe(3);
    expect(dueAt(created, 3).getTime() - created.getTime()).toBe(21 * D);
  });
  it("never repeats a step that was already sent", () => {
    expect(pick(7, [1])).toBeNull();
    expect(pick(21, [1, 2, 3])).toBeNull();
  });
  it("tolerates a few missed runs (grace window) but not a backlog", () => {
    expect(pick(7 + GRACE_DAYS)).toBe(1);
    expect(pick(7 + GRACE_DAYS + 0.1)).toBeNull();
    // 60 days old and never mailed: nothing, it does not flush steps 1-3
    expect(pick(60)).toBeNull();
  });
  it("skips a missed step instead of sending it late, and carries on with the next", () => {
    // step 1 never went out; on day 14 only step 2 is in its window
    expect(pick(14, [])).toBe(2);
  });
  it("stops after step 3", () => {
    expect(pick(28, [1, 2, 3])).toBeNull();
  });
  it("never touches a lead created before DRIP_SINCE (no backfill)", () => {
    const old = new Date("2026-11-20T00:00:00Z");
    expect(stepToSend({ createdAt: old, now: new Date(old.getTime() + 7 * D), since, sent: none })).toBeNull();
  });
  it("oldestRelevantLead is the later of DRIP_SINCE and the 24-day horizon", () => {
    const now = at(10);
    expect(oldestRelevantLead(now, since).getTime()).toBe(since.getTime());
    expect(oldestRelevantLead(at(100), since).getTime()).toBe(at(100).getTime() - (21 + GRACE_DAYS) * D);
  });
});

describe("firstName", () => {
  it("takes the first word", () => {
    expect(firstName("  Jane  Q Doe ")).toBe("Jane");
    expect(firstName("")).toBe("");
  });
});

describe("unsubscribe token", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  const secret = "s3cret";
  it("round-trips", () => {
    expect(verifyUnsubscribeToken(signUnsubscribeToken(id, secret), secret)).toBe(id);
  });
  it("rejects a wrong secret, a tampered id, a tampered mac, junk and empty", () => {
    const t = signUnsubscribeToken(id, secret);
    expect(verifyUnsubscribeToken(t, "other")).toBeNull();
    expect(verifyUnsubscribeToken(t.replace("5555", "6666"), secret)).toBeNull();
    expect(verifyUnsubscribeToken(t.slice(0, -2) + "xx", secret)).toBeNull();
    expect(verifyUnsubscribeToken("nope", secret)).toBeNull();
    expect(verifyUnsubscribeToken("", secret)).toBeNull();
    expect(verifyUnsubscribeToken(null, secret)).toBeNull();
    expect(verifyUnsubscribeToken(t, "")).toBeNull();
  });
  it("a token for one lead does not unsubscribe another", () => {
    const other = "99999999-2222-4333-8444-555555555555";
    const forged = `${other}.${signUnsubscribeToken(id, secret).split(".")[1]}`;
    expect(verifyUnsubscribeToken(forged, secret)).toBeNull();
  });
});
