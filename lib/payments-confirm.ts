// Library module: payments confirm.
import "server-only";
import { getOrderStatus } from "@/lib/payarc";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";

/**
 * The ONE place a payment advances to 'paid' (ADR-012). Re-fetches the order
 * from PayArc (authenticated — never trusts a webhook body) and, if PayArc says
 * settled, flips the matching row via the service role (RLS has no self-serve
 * 'paid' path). Idempotent; safe to call from both the browser-return handler
 * and the webhook receiver.
 */
export type ConfirmResult =
  | "paid"
  | "pending"
  | "unconfigured"
  | "not_found";

export async function confirmOrderById(orderId: string): Promise<ConfirmResult> {
  if (!serviceConfigured()) return "unconfigured";

  const svc = createServiceClient();
  const { data: row } = await svc
    .from("registration_payments")
    .select("id, status")
    .eq("payarc_order_id", orderId)
    .maybeSingle();
  if (!row) return "not_found";
  if (row.status === "paid") return "paid";

  const status = await getOrderStatus(orderId);

  if (status.paid) {
    await svc
      .from("registration_payments")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
        payarc_charge_id: status.chargeId ?? null,
      })
      .eq("id", row.id);
    return "paid";
  }
  return "pending";
}
