// Unit tests for tracked links.
import { describe, expect, it } from "vitest";
import {
  TRACKED_LINKS,
  buildSourceValue,
  parseSourceCookie,
  parseVariant,
  trackedLinkTarget,
} from "./tracked-links";

describe("tracked links", () => {
  it("sends Facebook ad slugs to the quick apply form", () => {
    for (const s of ["fb-local", "fb-region", "fb-retarget"]) {
      expect(trackedLinkTarget(s)).toBe("/apply");
    }
  });

  it("has the other ad-push slugs, all pointing at the landing page", () => {
    for (const s of ["google", "slide", "app", "email"]) {
      expect(trackedLinkTarget(s)).toBe("/");
      expect(TRACKED_LINKS[s].label.length).toBeGreaterThan(3);
    }
  });

  it("routes Google sitelink slugs to their own pages", () => {
    expect(trackedLinkTarget("google-program")).toBe("/program");
    expect(trackedLinkTarget("google-apply")).toBe("/apply");
    expect(trackedLinkTarget("google-believe")).toBe("/what-we-believe");
    expect(parseSourceCookie("google-apply:g-sl-apply")).toBe("google-apply:g-sl-apply");
  });

  it("never resolves prototype keys or unknown slugs", () => {
    expect(trackedLinkTarget("constructor")).toBeNull();
    expect(trackedLinkTarget("__proto__")).toBeNull();
    expect(trackedLinkTarget("nope")).toBeNull();
  });

  it("validates variants", () => {
    expect(parseVariant("carousel-2")).toBe("carousel-2");
    expect(parseVariant("a".repeat(32))).toBe("a".repeat(32));
    expect(parseVariant("a".repeat(33))).toBeNull();
    for (const bad of ["", "Upper", "has space", "a:b", "x/y", "<script>", null, undefined]) {
      expect(parseVariant(bad as string | null | undefined)).toBeNull();
    }
  });

  it("builds and re-validates the source cookie", () => {
    expect(buildSourceValue("fb-local", null)).toBe("fb-local");
    expect(buildSourceValue("fb-local", "v1")).toBe("fb-local:v1");
    expect(parseSourceCookie("fb-local")).toBe("fb-local");
    expect(parseSourceCookie("fb-local:v1")).toBe("fb-local:v1");
    expect(parseSourceCookie("evil")).toBeNull();
    expect(parseSourceCookie("constructor")).toBeNull();
    expect(parseSourceCookie("fb-local:Bad")).toBeNull();
    expect(parseSourceCookie("fb-local:a:b")).toBeNull();
    expect(parseSourceCookie("fb-local:")).toBeNull();
    expect(parseSourceCookie(undefined)).toBeNull();
  });
});
