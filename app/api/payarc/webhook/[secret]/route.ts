// Route handler for `/api/payarc/webhook/[secret]`.
import { type NextRequest } from "next/server";
import { safeEqual } from "@/lib/safe-equal";
import { confirmOrderById } from "@/lib/payments-confirm";

/**
 * PayArc webhook receiver (ADR-012). Deliveries are UNSIGNED (per the
 * processor sandbox), so the body is only a TRIGGER — never trusted. The URL-path
 * `[secret]` is the coarse gate; real confirmation is an authenticated re-fetch
 * in confirmOrderById. Always answers 200 so PayArc doesn't retry-storm.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ secret: string }> }
): Promise<Response> {
  const { secret } = await params;
  const expected = process.env.PAYARC_WEBHOOK_SECRET;
  if (!expected || !safeEqual(secret, expected)) {
    return new Response("not found", { status: 404 });
  }

  try {
    const body: unknown = await request.json().catch(() => null);
    const orderId = extractOrderId(body);
    if (orderId) await confirmOrderById(orderId);
  } catch {
    // Swallow — a bad payload must never cause a retry-storm.
  }
  return Response.json({ received: true });
}

/** Body shape is `{ event_type, request_payload, api_response }` — dig for an id. */
function extractOrderId(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const layers = [b.request_payload, b.api_response, b].filter(
    (x): x is Record<string, unknown> => Boolean(x) && typeof x === "object"
  );
  for (const layer of layers) {
    const nested =
      layer.data && typeof layer.data === "object"
        ? (layer.data as Record<string, unknown>)
        : layer;
    for (const key of ["order_id", "id", "order"]) {
      const v = nested[key];
      if (typeof v === "string" || typeof v === "number") return String(v);
      if (v && typeof v === "object") {
        const inner = (v as Record<string, unknown>).id;
        if (typeof inner === "string" || typeof inner === "number") return String(inner);
      }
    }
  }
  return null;
}
