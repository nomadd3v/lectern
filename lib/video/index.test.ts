// Unit tests for index.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createVideoProvider, isStreamConfigured } from "./index";

afterEach(() => vi.unstubAllEnvs());

describe("createVideoProvider", () => {
  it("is the mock (inert) when env is unset", async () => {
    vi.stubEnv("CF_STREAM_KEY_ID", "");
    vi.stubEnv("CF_STREAM_JWK", "");
    vi.stubEnv("CF_STREAM_CUSTOMER_CODE", "");
    expect(isStreamConfigured()).toBe(false);
    const p = createVideoProvider();
    expect(p.kind).toBe("mock");
    await expect(p.signPlayback({ assetId: "a".repeat(32), viewerId: "v", ttlSeconds: 60 })).rejects.toThrow();
  });
  it("is partially configured => still inert", () => {
    vi.stubEnv("CF_STREAM_KEY_ID", "k");
    vi.stubEnv("CF_STREAM_JWK", "");
    vi.stubEnv("CF_STREAM_CUSTOMER_CODE", "abcdefgh12345678");
    expect(isStreamConfigured()).toBe(false);
  });
});
