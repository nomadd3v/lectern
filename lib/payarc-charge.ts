/**
 * Pure settlement classification for PayArc charge responses.
 *
 * Deliberately free of `server-only` and of any network code: this is the logic
 * that decides whether a student's money actually moved, so it must be callable
 * from scripts/checks/payarc-charge-check.ts without a merchant key.
 */

export type ChargeOutcome = {
  chargeId: string;
  status: string;
  /** Settled: money captured in full. Only this may mark a payment 'paid'. */
  paid: boolean;
  /** Authorized but NOT captured — a hold on the card, not a settlement. */
  authorizedNotCaptured: boolean;
  /** Set when PayArc approved LESS than we asked for (partial auth). */
  partialCents: number | null;
  requestedCents: number;
  failureCode: string | null;
  failureMessage: string | null;
  authCode: string | null;
};

function asBool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  return null;
}

export function asCents(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * Turn a PayArc charge object into a settlement verdict. Pure and exported so
 * scripts/checks/payarc-charge-check.ts can assert it without a network call —
 * this is the logic that decides whether a student's money moved, so it must be
 * testable.
 *
 * Trusts PayArc's explicit booleans (`paid`, `captured`) and approved amounts
 * over the free-text `status`. The previous implementation regex-matched status
 * alone, which read the real value "authorized" as a failure and recorded a
 * live hold on a card as an unpaid row.
 */
export function classifyCharge(
  c: Record<string, unknown>,
  requestedCents: number
): ChargeOutcome {
  const chargeId = c.id ?? c.charge_id;
  const status = String(c.status ?? "");
  if (typeof chargeId !== "string" && typeof chargeId !== "number") {
    throw new Error(`PayArc charge response missing id: ${JSON.stringify(c).slice(0, 200)}`);
  }

  const paidFlag = asBool(c.paid);
  const capturedFlag = asBool(c.captured);
  // "submitted_for_settlement" is the status of EVERY fresh approval — the one
  // that matters most, and the one the original anchored list left out.
  const settledByStatus =
    /^(paid|succeeded|success|completed?|captured|settled|submitted_for_settlement)$/i.test(status);

  // Refusals are detected by SUBSTRING, and by the presence of a failure code —
  // never by an anchored status match. PayArc's refusal vocabulary is open: the
  // sandbox returned "failed_by_gateway" (direct rail, HTTP 422) and "FAILED"
  // (hosted rail, HTTP 200) for the same declined card, and neither matched the
  // old /^(failed|declined|...)$/ anchor. A declined charge still carries
  // `captured: 1`, so it read as settled and the student got free tuition. Any
  // future word containing fail/declin/reject/... now fails closed instead.
  const declinedByStatus =
    /(fail|declin|reject|refus|error|void|cancel|charge_?back|expired)/i.test(status);
  const hasFailure =
    (typeof c.failure_code === "string" && c.failure_code.length > 0) ||
    (typeof c.failure_message === "string" && c.failure_message.length > 0);
  // The 28-charge sandbox enumeration produced sixteen distinct declines, and
  // four of them ("Incorrect Pin", "Invalid CVV", "Pin Attempts Exceeded",
  // "Activity Limit Exceeded") contain no refusal word at all. `failure_code`
  // is what catches those — it is non-null on every decline observed and null
  // on every approval.
  const declined = declinedByStatus || hasFailure;

  // Corroboration, expressed only over fields present on BOTH charge shapes
  // (the nested charge.data node the hosted rail sees is narrower than
  // /v1/charges/{id}): every approval carries an auth_code, every decline has
  // it null. Checked with `in` so a response that omits the field entirely is
  // judged on the other signals rather than failing for a missing key.
  const authCodeRefutes = "auth_code" in c && c.auth_code == null;

  // In-flight, not settled and not refused. "order_under_process" is PayArc's
  // (observed) word for a hosted order whose payer hasn't finished.
  const authorizedByStatus =
    /^(authorized|authorised|pending|requires_capture|processing|in_process|order_under_process)$/i.test(
      status
    );

  // If PayArc approved less than we asked, that's a PARTIAL auth — money moved,
  // but not the amount billed. Never call that paid.
  const approved = asCents(c.amount_captured) ?? asCents(c.amount_approved) ?? null;
  const partialCents =
    approved != null && approved > 0 && approved < requestedCents ? approved : null;

  const settled =
    !declined &&
    !authCodeRefutes &&
    partialCents == null &&
    (paidFlag ?? capturedFlag ?? settledByStatus) === true;

  return {
    chargeId: String(chargeId),
    status,
    paid: settled,
    authorizedNotCaptured:
      !settled && !declined && (authorizedByStatus || capturedFlag === false || partialCents != null),
    partialCents,
    requestedCents,
    failureCode: typeof c.failure_code === "string" ? c.failure_code : null,
    failureMessage: typeof c.failure_message === "string" ? c.failure_message : null,
    authCode: typeof c.auth_code === "string" ? c.auth_code : null,
  };
}
