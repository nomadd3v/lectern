// Route handler for `/api/payarc/return`.
import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";
import { confirmOrderById } from "@/lib/payments-confirm";

/**
 * Browser return from PayArc hosted checkout (ADR-012). PayArc appends the order
 * id on the return URL (exact param name TBD against the live API — accept the
 * likely ones). We CONFIRM by an authenticated re-fetch, then land the student
 * back on /billing with the outcome.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const sp = request.nextUrl.searchParams;
  const orderId = sp.get("order") ?? sp.get("order_id") ?? sp.get("id");
  if (orderId) {
    const result = await confirmOrderById(orderId);
    if (result === "paid") redirect("/billing?paid=1");
  }
  redirect("/billing?pending=1");
}
