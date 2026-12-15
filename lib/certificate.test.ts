// Unit tests for certificate.
import { describe, expect, it } from "vitest";
import { certNameSize } from "./certificate";

describe("certNameSize", () => {
  it("keeps short names at full size", () => {
    expect(certNameSize("Prof. Rivera")).toBe("xl");
  });
  it("steps down for mid-length names", () => {
    expect(certNameSize("Maximiliana Alexandra Worthington")).toBe("lg");
  });
  it("uses the smallest size for a 60-character name", () => {
    const sixty = "Bartholomew Maximilian Alexander Featherstonehaugh-Whittaker";
    expect(sixty.length).toBe(60);
    expect(certNameSize(sixty)).toBe("md");
  });
});
