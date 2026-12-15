// Library module: payarc.
import "server-only";
import { asCents, classifyCharge, type ChargeOutcome } from "@/lib/payarc-charge";

export type { ChargeOutcome } from "@/lib/payarc-charge";
export { classifyCharge } from "@/lib/payarc-charge";

/**
 * PayArc payments client (ADR-012) — SERVER ONLY. The merchant key must never
 * reach the browser. Two rails: hosted checkout (payer is redirected to
 * `payment_form_url`; settlement confirmed by an authenticated re-fetch, since
 * webhooks are unsigned) and embedded fields (tokenised client-side).
 *
 * Unconfigured until `PAYARC_MERCHANT_KEY` is set; until then
 * `payarcConfigured()` is false and callers degrade gracefully. Defaults to the
 * processor's sandbox base URL and refuses to run against it in production.
 *
 * Known limitation: the order response shape (`payment_form_url`, `status`
 * values) is coded defensively and should be re-verified against the
 * processor's current docs.
 */

const SANDBOX_BASE = "https://testapi.payarc.net/v1";
const BASE = process.env.PAYARC_API_BASE ?? SANDBOX_BASE;
const KEY = process.env.PAYARC_MERCHANT_KEY;

export function payarcConfigured(): boolean {
  return Boolean(KEY);
}

async function request(
  path: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  if (!KEY) throw new Error("PayArc not configured (PAYARC_MERCHANT_KEY unset)");
  // Fail CLOSED, not open: an unset PAYARC_API_BASE in production would
  // silently route real cardholders at the sandbox gateway.
  if (process.env.NODE_ENV === "production" && BASE === SANDBOX_BASE) {
    throw new Error(
      "PayArc refusing to run: PAYARC_API_BASE is unset in production (would default to sandbox)"
    );
  }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  // PayArc certification requires the X-Request-Trace-Id of each sandbox call
  // (processor support). Log it for every call so the tracker can be filled from
  // server logs rather than a one-off harness.
  console.info(
    `[payarc] ${init.method ?? "GET"} ${path} -> ${res.status} trace=${
      res.headers.get("X-Request-Trace-Id") ?? "none"
    }`
  );
  return { ok: res.ok, status: res.status, body: body ?? {} };
}

/** The normal path: any non-2xx is an error. */
async function call(path: string, init: RequestInit): Promise<Record<string, unknown>> {
  const { ok, status, body } = await request(path, init);
  if (!ok) {
    throw new Error(`PayArc ${status}: ${JSON.stringify(body).slice(0, 300)}`);
  }
  return body;
}

/**
 * Find a charge object anywhere in an error body.
 *
 * A DECLINE IS NOT A TRANSPORT ERROR. PayArc reports the same refused card
 * three different ways (sandbox probe, 2026-09-06): HTTP 422 with the Charge
 * nested in the error body, HTTP 200 with `status: "FAILED"`, and HTTP 409 for
 * subscriptions. Throwing on the 422 turned "your card was declined" into a
 * 500, so the payer saw a crash instead of a reason and nothing was recorded.
 * We dig the charge out and let classifyCharge() render the verdict.
 */
function findChargeNode(body: Record<string, unknown>): Record<string, unknown> | null {
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number): Record<string, unknown> | null => {
    if (depth > 4 || !v || typeof v !== "object" || seen.has(v)) return null;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) {
        const hit = walk(item, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    const o = v as Record<string, unknown>;
    const id = o.id ?? o.charge_id;
    const looksLikeCharge =
      (typeof id === "string" || typeof id === "number") &&
      ("status" in o || "failure_code" in o || "amount" in o);
    if (looksLikeCharge) return o;
    for (const child of Object.values(o)) {
      const hit = walk(child, depth + 1);
      if (hit) return hit;
    }
    return null;
  };
  return walk(body, 0);
}

function unwrap(body: Record<string, unknown>): Record<string, unknown> {
  // PayArc responses are sometimes wrapped in { data: {...} }.
  const data = body.data;
  return data && typeof data === "object" ? (data as Record<string, unknown>) : body;
}

/** Create a hosted-checkout order → the URL to redirect the payer to. */
export async function createHostedOrder(input: {
  amountCents: number;
  currency?: string;
  reference?: string;
}): Promise<{ orderId: string; paymentFormUrl: string }> {
  const body = await call("/orders", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amountCents, // integer cents
      currency: (input.currency ?? "usd").toLowerCase(),
      ...(input.reference ? { order_reference: input.reference } : {}),
    }),
  });
  const o = unwrap(body);
  const paymentFormUrl = o.payment_form_url;
  const orderId = o.id ?? o.order_id;
  if (typeof paymentFormUrl !== "string" || (typeof orderId !== "string" && typeof orderId !== "number")) {
    throw new Error(`PayArc order response missing payment_form_url/id: ${JSON.stringify(o).slice(0, 200)}`);
  }
  return { orderId: String(orderId), paymentFormUrl };
}

/**
 * Charge a card token from the browser hosted-fields tokenizer (ADR-012 embedded
 * rail). The PAN never touches us — PayArc's iframe tokenizes client-side and the
 * browser sends only the opaque `token_id` here. We charge server-side with the
 * merchant key, so the response is authenticated (unlike the unsigned webhooks) —
 * no re-fetch needed to trust it.
 *
 * ⚠ The hosted-fields token field (`token_id`) and the charge success shape are
 * still coded defensively here. Tokenization itself is no longer blocked — PayArc
 * resolved the support ticket (missed account configuration on their side) and the
 * tokenize → authorize → capture → refund lifecycle has been confirmed live in
 * our sandbox since 2026-07-28; re-verify these shapes against a live 200 from
 * the church's own merchant before go-live.
 */
/**
 * PayArc's AVS pass/block rule (`avs_parameters`, 1–6). Sending ANY value turns
 * enforcement on with block as the default; the value names the one ZIP/street
 * combination to pass or block. We collect ZIP only, so street always fails —
 * 2 ("ZIP matches, street fails → pass") lets a correct ZIP through and leaves a
 * wrong ZIP to the default block. 5 would block correct ZIPs.
 *
 * Off unless PAYARC_AVS_PARAMETERS is set, because the sandbox reports "no
 * match" for every card and blocks every charge once this is on. Turn it on in
 * production only, after the live check in a design note (not included)
 * (correct ZIP → 201, wrong ZIP → 403). One-time charges only — PayArc has no
 * AVS field on subscriptions.
 */
const AVS_PARAMETERS = (() => {
  const raw = process.env.PAYARC_AVS_PARAMETERS;
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n : undefined;
})();

/**
 * PayArc refused the charge on the AVS rule (403, no charge object). Distinct
 * from a transport error because it is known-safe: the sandbox showed a blocked
 * attempt leaves no charge and no authorization, so the payer can simply fix
 * the ZIP and try again.
 */
export class AvsBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AvsBlockedError";
  }
}

export async function createCharge(input: {
  tokenId: string;
  amountCents: number;
  currency?: string;
  reference?: string;
}): Promise<ChargeOutcome> {
  const { ok, status, body } = await request("/charges", {
    method: "POST",
    body: JSON.stringify({
      token_id: input.tokenId,
      amount: input.amountCents, // integer cents
      currency: (input.currency ?? "usd").toLowerCase(),
      capture: true,
      ...(input.reference ? { order_reference: input.reference } : {}),
      ...(AVS_PARAMETERS ? { avs_parameters: AVS_PARAMETERS } : {}),
    }),
  });
  if (!ok) {
    // A declined card comes back as a 422 carrying the Charge. Classify it —
    // classifyCharge reads the failure_code and returns paid:false, which is a
    // decline the caller can show the payer. Only a body with NO charge in it
    // is a real transport/config error worth throwing on.
    const node = findChargeNode(body);
    if (!node) {
      const message = String((body as { message?: unknown })?.message ?? "");
      if (status === 403 && /blocked due to invalid zip/i.test(message)) {
        throw new AvsBlockedError(message);
      }
      throw new Error(`PayArc ${status}: ${JSON.stringify(body).slice(0, 300)}`);
    }
    return classifyCharge(node, input.amountCents);
  }
  return classifyCharge(unwrap(body), input.amountCents);
}

/**
 * Refund a captured charge. POST /v1/charges/{id}/refunds.
 * PayArc only refunds a charge that has already batched; use `voidCharge` for
 * a same-day reversal before batch.
 */
export async function refundCharge(
  chargeId: string,
  amountCents?: number
): Promise<{ status: string; refundedCents: number | null }> {
  const body = await call(`/charges/${encodeURIComponent(chargeId)}/refunds`, {
    method: "POST",
    body: JSON.stringify(amountCents != null ? { amount: amountCents } : {}),
  });
  const c = unwrap(body);
  return {
    status: String(c.status ?? ""),
    refundedCents: asCents(c.amount_refunded),
  };
}

/**
 * Void an uncaptured / same-day charge. POST /v1/charges/{id}/void.
 * `reason` is REQUIRED by PayArc — omitting it 422s with
 * "The reason field is required." (sandbox, 2026-08-11, trace a2799573), which
 * made every void fall through to the refund path.
 */
export async function voidCharge(
  chargeId: string,
  reason = "requested_by_customer"
): Promise<{ status: string; voidedCents: number | null }> {
  const body = await call(`/charges/${encodeURIComponent(chargeId)}/void`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
  const c = unwrap(body);
  return {
    status: String(c.status ?? ""),
    voidedCents: asCents(c.amount_voided),
  };
}

/**
 * Authenticated re-fetch of an order — the source of truth for settlement.
 *
 * ⚠ It must be `/orders/{id}/charge`, NOT `/orders/{id}`. Two traps, both hit in
 * sandbox 2026-08-11: plain `/orders/{id}` rejects the merchant key outright
 * (401 "Unauthenticated" — it takes the per-order token instead), and even when
 * authenticated it returns the checkout-page bootstrap, which carries no
 * settlement fields at all. `/orders/{id}/charge` takes the merchant key and
 * embeds the actual charge under `charge.data[]` (empty until the payer pays).
 *
 * Settlement is decided by the CHARGE, not the order's status string, so a
 * partial approval or a bare authorization can't read as paid — same
 * classifyCharge() the embedded rail uses. The order's own `amount` is the
 * expected-amount authority.
 */
export async function getOrderStatus(orderId: string): Promise<{
  status: string;
  paid: boolean;
  chargeId?: string;
}> {
  const body = await call(`/orders/${encodeURIComponent(orderId)}/charge`, {
    method: "GET",
  });
  const o = unwrap(body);
  const status = String(o.status ?? "");

  // `charge.data` is an ARRAY while the order is unpaid and an OBJECT once a
  // charge exists (sandbox, 2026-09-06). Handling only the array meant every
  // genuinely paid order read back as paid:false — the confirmation path for
  // the hosted rail could never succeed.
  const charges = (o.charge as { data?: unknown } | undefined)?.data;
  const first = Array.isArray(charges) ? charges[0] : charges;
  if (!first || typeof first !== "object") {
    return { status, paid: false };
  }
  const charge = unwrap(first as Record<string, unknown>);
  // classifyCharge throws on an id-less charge; an unrecognisable node must read
  // as "not paid yet", never as an exception thrown at the webhook receiver.
  if (charge.id == null && charge.charge_id == null) {
    return { status, paid: false };
  }
  const outcome = classifyCharge(charge, asCents(o.amount) ?? 0);
  return { status, paid: outcome.paid, chargeId: outcome.chargeId };
}

/* ─────────────────────────────────────────────────────────────────────────────
 * Recurring stack — customers, saved cards, subscriptions (ADR-012, monthly
 * tuition). Shapes below are all verified against the sandbox (cert sweep
 * 2026-08-11 + subscription probe 2026-09-06); the field-name traps are real and
 * each cost a failed call, so do not "tidy" them.
 * ───────────────────────────────────────────────────────────────────────────── */

/** The one recurring plan, created once in the PayArc dashboard/API and pinned
 *  by env. Both monthly tuition plans bill the same $100/mo — they differ only
 *  in TERM, which PayArc cannot express (see `subscriptionsConfigured`), so one
 *  plan serves both. Minting a plan per checkout would litter the merchant with
 *  junk plans. */
const MONTHLY_PLAN_ID = process.env.PAYARC_MONTHLY_PLAN_ID;
/** The discounted $75/mo rate — a SECOND PayArc plan, because a PayArc plan IS
 *  its amount: there is no per-subscription price field. Unset = that rate is
 *  not billable on the card rail. */
const AUDIT_PLAN_ID = process.env.PAYARC_AUDIT_PLAN_ID;

/**
 * A monthly rate -> the PayArc plan that bills exactly that rate.
 *
 * Keyed on the AMOUNT, not on a tier name, because that is what PayArc actually
 * models. The two rates the price sheet produces on its own are $100 (standard)
 * and $75 ($100 less the client's $25/mo discount, whether the student is an Example
 * member auditing or on the eldership) — so the two existing env plans still
 * cover every non-override case.
 *
 * Any other rate comes from a per-student override on `student_billing`, and is
 * only billable once an admin creates a matching plan in the PayArc dashboard
 * and pastes its id into `student_billing.payarc_plan_id`. Returning undefined
 * here is what stops the app from silently charging the standard rate.
 */
export function payarcPlanIdForRate(monthlyRateCents: number): string | undefined {
  if (monthlyRateCents === 10_000) return MONTHLY_PLAN_ID;
  if (monthlyRateCents === 7_500) return AUDIT_PLAN_ID;
  return undefined;
}

export function subscriptionsConfigured(planId?: string | null): boolean {
  return Boolean(KEY && (planId ?? MONTHLY_PLAN_ID));
}

/**
 * Create a customer and attach the tokenized card in one step.
 *
 * ⚠ Two traps: the id field is `customer_id`, not `id`; and the card MUST be
 * attached by a follow-up PATCH — passing `token_id` at creation is accepted and
 * silently does nothing (`source_id` stays null), after which creating a
 * subscription 409s "Customer has no source attached". `POST /customers/{id}/cards`
 * is a 404. (sandbox, 2026-08-11)
 */
export async function createCustomerWithCard(input: {
  tokenId: string;
  email: string;
  name?: string;
}): Promise<{ customerId: string }> {
  const created = unwrap(
    await call("/customers", {
      method: "POST",
      body: JSON.stringify({
        email: input.email,
        ...(input.name ? { name: input.name } : {}),
      }),
    })
  );
  const customerId = created.customer_id ?? created.id;
  if (typeof customerId !== "string" && typeof customerId !== "number") {
    throw new Error(
      `PayArc customer response missing customer_id: ${JSON.stringify(created).slice(0, 200)}`
    );
  }
  await call(`/customers/${encodeURIComponent(String(customerId))}`, {
    method: "PATCH",
    body: JSON.stringify({ token_id: input.tokenId }),
  });
  return { customerId: String(customerId) };
}

export type SubscriptionOutcome = {
  subscriptionId: string;
  planId: string;
  status: string;
  /** Unix seconds — when PayArc will bill the next cycle. */
  currentPeriodEnd: number | null;
};

/**
 * Start a recurring subscription for a customer who already has a saved card.
 *
 * ⚠ PayArc bills the FIRST cycle immediately on creation (verified 2026-09-06 —
 * a captured charge appears against the customer the same second). Tell the
 * student that; "your first payment was charged today" is the truthful copy.
 *
 * ⚠ There is NO way to bound the term. `cycles`, `end_date`, `no_of_payments`,
 * `total_cycles` and friends are either 201-and-ignored (`end_at` comes back
 * null) or rejected; `cancel_at_period_end` PATCHes straight back to 0. The
 * caller therefore owns the stop date — see `tuition_subscriptions.ends_at` and
 * the subscription sweep.
 *
 * ⚠ PayArc dedupes: an identical (customer, plan) pair posted twice in quick
 * succession 409s "Possible Duplicate Request". That's a double-submit guard,
 * not a failure to act — never retry it blindly.
 */
export async function createSubscription(input: {
  customerId: string;
  /** The PayArc plan to bill against — resolved by the caller from the
   *  student's monthly rate (`payarcPlanIdForRate`) or from a per-student
   *  override. A plan IS its amount, so this is how the price is set. */
  planId: string;
}): Promise<SubscriptionOutcome> {
  const planId = input.planId;
  if (!planId) {
    throw new Error("PayArc subscriptions not configured (no plan id for this rate)");
  }
  const s = unwrap(
    await call("/subscriptions", {
      method: "POST",
      body: JSON.stringify({
        customer_id: input.customerId,
        plan_id: planId,
      }),
    })
  );
  const subscriptionId = s.id ?? s.subscription_id;
  if (typeof subscriptionId !== "string" && typeof subscriptionId !== "number") {
    throw new Error(
      `PayArc subscription response missing id: ${JSON.stringify(s).slice(0, 200)}`
    );
  }
  const periodEnd = s.current_period_end;
  return {
    subscriptionId: String(subscriptionId),
    planId,
    status: String(s.status ?? ""),
    currentPeriodEnd: typeof periodEnd === "number" ? periodEnd : null,
  };
}

/**
 * Stop billing. `PATCH /subscriptions/{id}/cancel` — never `DELETE`, which
 * destroys PayArc's own record of the agreement (ADR-002: financial records are
 * not deleted). After cancelling, the row appears in the LIST with
 * `status: "canceled"` and a `canceled_at` stamp.
 */
export async function cancelSubscription(subscriptionId: string): Promise<{ status: string }> {
  const s = unwrap(
    await call(`/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
      method: "PATCH",
      body: JSON.stringify({}),
    })
  );
  return { status: String(s.status ?? "canceled") };
}

/**
 * Read a subscription back from PayArc.
 *
 * ⚠ `GET /subscriptions/{id}` 404s — retrieve-by-id does not exist on this API
 * (verified 2026-09-06; the certification sweep only ever exercised List,
 * Update and Cancel). The LIST is the only read path, so this pages through it.
 * Returns null when the id isn't found rather than throwing — a missing
 * subscription must read as "unknown", never as an outage.
 */
export async function findSubscription(
  subscriptionId: string
): Promise<{ status: string; canceledAt: number | null } | null> {
  const body = await call("/subscriptions?limit=100", { method: "GET" });
  const raw = body.data ?? body;
  const list = Array.isArray(raw) ? raw : [];
  const hit = list.find(
    (s): s is Record<string, unknown> =>
      Boolean(s) && typeof s === "object" && String((s as Record<string, unknown>).id) === subscriptionId
  );
  if (!hit) return null;
  const canceledAt = hit.canceled_at;
  return {
    status: String(hit.status ?? ""),
    canceledAt: typeof canceledAt === "number" ? canceledAt : null,
  };
}
