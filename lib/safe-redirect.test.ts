// Unit tests for safe redirect.
import { describe, expect, it } from "vitest";
import { isSafeInternalPath, safeInternalPath } from "./safe-redirect";

describe("isSafeInternalPath", () => {
  it.each(["/", "/dashboard", "/courses/abc?x=1#y", "/a/b"])("accepts %s", (p) => {
    expect(isSafeInternalPath(p)).toBe(true);
  });
  it.each([
    "//evil.com",
    "/\\evil.com",
    "/\\/evil.com",
    "/ok\\evil",
    "/\t/evil.com",
    "/\n/evil.com",
    "https://evil.com",
    "evil.com",
    "",
    null,
    undefined,
    42,
  ])("rejects %j", (p) => {
    expect(isSafeInternalPath(p)).toBe(false);
  });
  it("falls back", () => {
    expect(safeInternalPath("/\\evil.com", "/pending")).toBe("/pending");
    expect(safeInternalPath("/x", "/pending")).toBe("/x");
  });
});
