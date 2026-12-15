/**
 * Assertions for classifyCharge() — the function that decides whether a
 * student's money actually moved. Pure, so no network and no merchant key.
 *
 * Every case below is a real money-vs-records hazard, not a hypothetical. The
 * "authorized" case is the one that shipped broken: the old implementation
 * regex-tested the status string only, matched none of it, and recorded a live
 * authorization hold as a failed payment.
 *
 * Run: npx -y tsx scripts/checks/payarc-charge-check.ts
 */

import assert from "node:assert/strict";
import { classifyCharge } from "../../lib/payarc-charge";

let n = 0;
function check(name: string, fn: () => void): void {
  fn();
  n++;
  void name;
}

const AMT = 9900;

// ── Settled ────────────────────────────────────────────────────────────────
check("paid:true is settled", () => {
  const r = classifyCharge({ id: "ch_1", status: "succeeded", paid: true }, AMT);
  assert.equal(r.paid, true);
  assert.equal(r.authorizedNotCaptured, false);
});

check("captured:1 (numeric bool) is settled", () => {
  const r = classifyCharge({ id: "ch_2", status: "whatever", captured: 1 }, AMT);
  assert.equal(r.paid, true);
});

check("status alone can settle when no booleans are present", () => {
  const r = classifyCharge({ id: "ch_3", status: "captured" }, AMT);
  assert.equal(r.paid, true);
});

// ── The regression that shipped ────────────────────────────────────────────
check("REGRESSION: 'authorized' is NOT paid and NOT a failure", () => {
  const r = classifyCharge({ id: "ch_4", status: "authorized", captured: false }, AMT);
  assert.equal(r.paid, false, "an authorization is not a settlement");
  assert.equal(r.authorizedNotCaptured, true, "must be reconcilable, not marked failed");
});

check("REGRESSION: 'authorized' with no captured flag still reconciles", () => {
  const r = classifyCharge({ id: "ch_5", status: "authorized" }, AMT);
  assert.equal(r.paid, false);
  assert.equal(r.authorizedNotCaptured, true);
});

// ── Partial approval ───────────────────────────────────────────────────────
check("partial approval is never paid", () => {
  const r = classifyCharge(
    { id: "ch_6", status: "succeeded", paid: true, amount_captured: 5000 },
    AMT
  );
  assert.equal(r.paid, false, "approving less than billed is not payment");
  assert.equal(r.partialCents, 5000);
  assert.equal(r.authorizedNotCaptured, true);
});

check("full approval via amount_captured is paid", () => {
  const r = classifyCharge(
    { id: "ch_7", status: "succeeded", paid: true, amount_captured: AMT },
    AMT
  );
  assert.equal(r.paid, true);
  assert.equal(r.partialCents, null);
});

// ── Declines ───────────────────────────────────────────────────────────────
check("declined status is a failure, not a hold", () => {
  const r = classifyCharge(
    {
      id: "ch_8",
      status: "failed",
      paid: false,
      failure_code: "DECLINED-051",
      failure_message: "INSUFFICIENT FUNDS",
    },
    AMT
  );
  assert.equal(r.paid, false);
  assert.equal(r.authorizedNotCaptured, false);
  assert.equal(r.failureMessage, "INSUFFICIENT FUNDS");
  assert.equal(r.failureCode, "DECLINED-051");
});

check("paid:false wins over a settled-looking status", () => {
  const r = classifyCharge({ id: "ch_9", status: "captured", paid: false }, AMT);
  assert.equal(r.paid, false);
});

check("voided is a failure, not a hold", () => {
  const r = classifyCharge({ id: "ch_10", status: "voided" }, AMT);
  assert.equal(r.paid, false);
  assert.equal(r.authorizedNotCaptured, false);
});

// ── Declines (the open-vocabulary hazard) ──────────────────────────────────
// Three transports, one refused card, three different words — all observed in
// the sandbox on 2026-09-06. The old anchored regex matched none of them, and
// because a declined charge still carries `captured: 1`, all three read as
// PAID. That is free tuition, so each has an assertion of its own.
check("failed_by_gateway is a decline even with captured:1", () => {
  const r = classifyCharge(
    { id: "ch_d1", status: "failed_by_gateway", captured: 1, failure_code: "D0008" },
    AMT
  );
  assert.equal(r.paid, false);
  assert.equal(r.failureCode, "D0008");
});

check("hosted rail FAILED (HTTP 200) is a decline", () => {
  const r = classifyCharge({ id: "ch_d2", status: "FAILED", captured: 1 }, AMT);
  assert.equal(r.paid, false);
});

check("a failure_code alone declines, whatever the status says", () => {
  const r = classifyCharge(
    { id: "ch_d3", status: "succeeded", paid: true, failure_code: "D0008" },
    AMT
  );
  assert.equal(r.paid, false);
});

check("the four wordless declines are caught by failure_code", () => {
  // Verbatim from the sandbox enumeration: no refusal word in the status, and
  // captured:1 with amount_captured = the full amount. Only failure_code and a
  // null auth_code give these away.
  const cases: [string, string][] = [
    ["Incorrect Pin", "D2008"],
    ["Invalid CVV", "D2020"],
    ["Pin Attempts Exceeded", "D2009"],
    ["Activity Limit Exceeded", "D2031"],
  ];
  for (const [status, code] of cases) {
    const r = classifyCharge(
      { id: "ch_w", status, failure_code: code, captured: 1, amount_captured: AMT, auth_code: null },
      AMT
    );
    assert.equal(r.paid, false, status);
  }
});

check("a null auth_code refutes settlement on its own", () => {
  const r = classifyCharge({ id: "ch_a0", status: "captured", captured: 1, auth_code: null }, AMT);
  assert.equal(r.paid, false);
});

check("submitted_for_settlement — every fresh approval — is settled", () => {
  const r = classifyCharge(
    {
      id: "ch_s1",
      status: "submitted_for_settlement",
      captured: true,
      amount_captured: AMT,
      auth_code: "TAS123",
      failure_code: null,
    },
    AMT
  );
  assert.equal(r.paid, true);
});

check("an unknown refusal word still fails closed", () => {
  for (const status of ["payment_rejected", "card_declined_by_issuer", "auth_failure"]) {
    const r = classifyCharge({ id: "ch_d4", status, captured: 1 }, AMT);
    assert.equal(r.paid, false, status);
  }
});

check("order_under_process is in-flight, not settled and not declined", () => {
  const r = classifyCharge({ id: "ch_p1", status: "order_under_process" }, AMT);
  assert.equal(r.paid, false);
  assert.equal(r.authorizedNotCaptured, true);
});

// ── Shape guards ───────────────────────────────────────────────────────────
check("a response with no id throws rather than silently passing", () => {
  assert.throws(() => classifyCharge({ status: "succeeded", paid: true }, AMT), /missing id/);
});

check("numeric charge ids are stringified", () => {
  const r = classifyCharge({ id: 12345, status: "succeeded", paid: true }, AMT);
  assert.equal(r.chargeId, "12345");
});

check("auth code is surfaced for reconciliation", () => {
  const r = classifyCharge(
    { id: "ch_11", status: "authorized", auth_code: "OK1234" },
    AMT
  );
  assert.equal(r.authCode, "OK1234");
});

console.log(`payarc-charge-check: ${n} assertions passed`);
