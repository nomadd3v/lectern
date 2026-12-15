// Route handler for `/admin/payments/quickbooks`.
import { type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { buildIif } from "@/lib/quickbooks-iif";

/**
 * GET /admin/payments/quickbooks?from=YYYY-MM-DD&to=YYYY-MM-DD — an IIF file of
 * every PAID payment in the range, for QuickBooks Desktop (lib/quickbooks-iif).
 * Admin-only; reads under RLS like the Payments page. Refunds aren't exported —
 * reverse those in QuickBooks by hand.
 */
export async function GET(request: NextRequest): Promise<Response> {
  await requireAdmin();
  const { searchParams } = new URL(request.url);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";

  const supabase = await createClient();
  let query = supabase
    .from("registration_payments")
    .select("id, kind, amount_cents, paid_at, created_at, funded_by, payarc_charge_id, student_id, tier, plan, instalment_no, admin_fee_cents")
    .eq("status", "paid")
    .is("deleted_at", null)
    .order("paid_at", { ascending: true });
  // Dates are the church's (Eastern) calendar days.
  if (day.test(from)) query = query.gte("paid_at", `${from}T00:00:00-04:00`);
  if (day.test(to)) query = query.lte("paid_at", `${to}T23:59:59.999-04:00`);
  const { data: payments, error } = await query;
  if (error) return new Response(error.message, { status: 500 });

  const ids = [...new Set((payments ?? []).map((p) => p.student_id))];
  const { data: people } = ids.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", ids)
    : { data: [] };
  const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name || p.email || p.id]));

  const iif = buildIif(
    (payments ?? []).map((p) => ({
      id: p.id,
      kind: p.kind,
      amountCents: p.amount_cents,
      paidAt: p.paid_at ?? p.created_at,
      fundedBy: p.funded_by,
      chargeId: p.payarc_charge_id,
      tier: p.tier,
      plan: p.plan,
      instalmentNo: p.instalment_no,
      adminFeeCents: p.admin_fee_cents,
      studentName: nameOf.get(p.student_id) ?? p.student_id,
    }))
  );

  const label = [from, to].filter((d) => day.test(d)).join("_to_") || "all";
  return new Response(iif, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="example-seminary-payments_${label}.iif"`,
      "Cache-Control": "no-store",
    },
  });
}
