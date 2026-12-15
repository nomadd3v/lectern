// Unit tests for start terms.
import { describe, expect, it } from "vitest";
import { START_TERM_OPTIONS, startTermLabel } from "./start-terms";

describe("start terms", () => {
  it("offers the three rolling-start choices, asap first", () => {
    expect(START_TERM_OPTIONS.map((o) => o.value)).toEqual(["asap", "next-month", "unsure"]);
  });
  it("labels current values", () => {
    expect(startTermLabel("asap")).toBe("As soon as I'm approved");
    expect(startTermLabel("unsure")).toBe("Not sure yet");
  });
  it("still labels values stored by the old fixed-term form", () => {
    expect(startTermLabel("2026-11-16")).toMatch(/Nov 16/);
    expect(startTermLabel("2027-02-15")).toMatch(/Feb 15/);
  });
  it("returns null for anything else", () => {
    expect(startTermLabel("whenever")).toBeNull();
  });
});
