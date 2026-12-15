// Unit tests for urls.
import { describe, expect, it } from "vitest";
import { isVideoUid, streamEmbedUrl } from "./urls";

describe("isVideoUid", () => {
  it("accepts a 32-char hex uid", () => expect(isVideoUid("a".repeat(32))).toBe(true));
  it.each(["a/b" + "c".repeat(20), "c".repeat(20) + ".x", "c".repeat(20) + "?x=1", "short", "", "../" + "a".repeat(20)])(
    "rejects %s",
    (s) => expect(isVideoUid(s)).toBe(false)
  );
  it("rejects non-strings", () => expect(isVideoUid(null)).toBe(false));
});

describe("streamEmbedUrl", () => {
  it("builds the iframe URL", () =>
    expect(streamEmbedUrl("abcdefgh12345678", "a.b.c")).toBe(
      "https://customer-abcdefgh12345678.cloudflarestream.com/a.b.c/iframe"
    ));
  it("rejects a bad customer code or token", () => {
    expect(() => streamEmbedUrl("evil.com/", "a.b.c")).toThrow();
    expect(() => streamEmbedUrl("abcdefgh12345678", "a/b")).toThrow();
  });
});
