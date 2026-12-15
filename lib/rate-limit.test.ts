// Unit tests for rate limit.
import { describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/lib/supabase/service", () => ({
  serviceConfigured: () => true,
  createServiceClient: () => ({ rpc }),
}));
import { clientIp, rateLimit } from "./rate-limit";

describe("rateLimit", () => {
  it("allows while the RPC says true, refuses when false", async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null });
    expect(await rateLimit("k", { limit: 1, windowSeconds: 60 })).toBe(true);
    rpc.mockResolvedValueOnce({ data: false, error: null });
    expect(await rateLimit("k", { limit: 1, windowSeconds: 60 })).toBe(false);
  });
  it("fail-closed refuses on RPC error, default fails open", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await rateLimit("k", { limit: 1, windowSeconds: 60 }, { failClosed: true })).toBe(false);
    expect(await rateLimit("k", { limit: 1, windowSeconds: 60 })).toBe(true);
  });
  it("clientIp takes the first forwarded hop", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
