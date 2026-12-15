// Unit tests for public routes.
import { describe, expect, it } from "vitest";
import { isAnalyticsPath, isAppPath, isPublicPath } from "./public-routes";

describe("analytics path allowlist", () => {
  it("allows only the public marketing pages, by exact path", () => {
    for (const p of ["/", "/program", "/apply", "/what-we-believe", "/privacy"]) {
      expect(isAnalyticsPath(p)).toBe(true);
    }
  });

  it("never allows auth, billing, utility or signed-in routes", () => {
    for (const p of [
      "/login", "/signup", "/forgot-password", "/reset-password", "/billing",
      "/dashboard", "/courses", "/admin/analytics", "/pending", "/auth/confirm",
      "/go/fb-local", "/m/abc", "/apply/extra", "/program/x", "/seminary",
    ]) {
      expect(isAnalyticsPath(p)).toBe(false);
    }
  });

  it("lets the drip cron and unsubscribe links through signed-out, but never indexes them", () => {
    for (const p of ["/api/cron/drip", "/api/cron/finish-reminder", "/unsubscribe", "/api/unsubscribe"]) {
      expect(isPublicPath(p)).toBe(true);
      expect(isAnalyticsPath(p)).toBe(false);
    }
  });

  it("makes /privacy reachable signed-out", () => {
    expect(isPublicPath("/privacy")).toBe(true);
  });
});

describe("app path (signed-out -> login) vs unknown path (-> not found)", () => {
  it("treats every (app) group root, /dev and /api as the app", () => {
    for (const p of [
      "/dashboard", "/courses", "/courses/abc/lessons/1", "/admin/analytics",
      "/billing", "/account", "/dev", "/api/anything",
    ]) {
      expect(isAppPath(p)).toBe(true);
    }
  });

  it("does not claim public pages or typos, so they render not-found instead of a login wall", () => {
    for (const p of ["/", "/apply", "/program", "/aply", "/programs", "/dashboards", "/some-old-link"]) {
      expect(isAppPath(p)).toBe(false);
    }
  });
});
