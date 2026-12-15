/**
 * Assertions for isPublicPath() — the proxy's signed-out allowlist.
 *
 * The case that shipped broken: PayArc's webhook and the Vercel term-end cron
 * are machine callers with no browser session, so the proxy redirected both to
 * /login with a 307 (confirmed against production, 2026-09-06). The sweep that
 * stops billing a student after their term had therefore never run once.
 *
 * The opposite mistake is just as expensive, so it is asserted too: un-gating
 * the whole "/api/payarc" prefix would expose /api/payarc/return, which is a
 * payer redirect that reads the caller's session.
 *
 * Run: npx -y tsx scripts/checks/public-routes-check.ts
 */

import assert from "node:assert/strict";
import { isPublicPath } from "../../lib/public-routes";

let n = 0;
function check(name: string, fn: () => void): void {
  fn();
  n++;
  void name;
}

// ── Machine callers: must be reachable signed-out ──────────────────────────
check("the retired cron sweep is no longer public", () => {
  assert.equal(isPublicPath("/api/payarc/subscription-sweep"), false);
});

check("the webhook is public, secret segment and all", () => {
  assert.equal(isPublicPath("/api/payarc/webhook"), true);
  assert.equal(isPublicPath("/api/payarc/webhook/some-secret-value"), true);
});

// ── The narrow-listing guard ───────────────────────────────────────────────
check("the payer return route stays gated", () => {
  assert.equal(isPublicPath("/api/payarc/return"), false);
});

check("no bare /api un-gating leaked in", () => {
  assert.equal(isPublicPath("/api/payarc"), false);
  assert.equal(isPublicPath("/api/anything-else"), false);
});

// ── Still-true baselines ───────────────────────────────────────────────────
check("public pages stay public", () => {
  for (const p of ["/", "/apply", "/program", "/login", "/m/tok", "/go/x"]) {
    assert.equal(isPublicPath(p), true, p);
  }
});

check('"/" is matched exactly, not as a prefix', () => {
  assert.equal(isPublicPath("/courses/abc"), false);
  assert.equal(isPublicPath("/admin/users"), false);
});

console.log(`public-routes-check: ${n} assertions passed`);
