// Unit tests for route.
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const req = (auth?: string) =>
  new NextRequest("https://lms.example.edu/api/cron/finish-reminder", { headers: auth ? { authorization: auth } : {} });

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/cron/finish-reminder", () => {
  it("404s without the cron secret, and when CRON_SECRET is unset", async () => {
    vi.stubEnv("CRON_SECRET", "abc");
    expect((await GET(req())).status).toBe(404);
    expect((await GET(req("Bearer wrong"))).status).toBe(404);
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(req("Bearer "))).status).toBe(404);
  });

  it("with the secret but DRIP_ENABLED unset, reports disabled and does nothing", async () => {
    vi.stubEnv("CRON_SECRET", "abc");
    vi.stubEnv("DRIP_ENABLED", "");
    const res = await GET(req("Bearer abc"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ran: false, reason: "disabled", sent: 0 });
  });
});
