// Unit tests for format bytes.
import { describe, expect, it } from "vitest";
import { formatBytes } from "./format-bytes";

describe("formatBytes", () => {
  it("never renders a small file as 0.0 MB", () => {
    expect(formatBytes(20980)).toBe("20 KB");
    expect(formatBytes(383655)).toBe("375 KB");
  });
  it("picks the unit by magnitude", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2403017)).toBe("2.3 MB");
    expect(formatBytes(50 * 1024 * 1024)).toBe("50 MB");
    expect(formatBytes(1.5 * 1024 ** 3)).toBe("1.5 GB");
  });
  it("is blank for garbage input", () => {
    expect(formatBytes(-1)).toBe("");
    expect(formatBytes(Number.NaN)).toBe("");
  });
});
