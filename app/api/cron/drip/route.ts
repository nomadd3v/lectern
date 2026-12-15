// Route handler for `/api/cron/drip`.
import { type NextRequest } from "next/server";
import { safeEqual } from "@/lib/safe-equal";
import { runDripForDefaultTenant } from "@/lib/drip-run";

/**
 * Vercel Cron (vercel.json, daily) -> weekly lead drip (ADR-023).
 * Vercel sends `Authorization: Bearer $CRON_SECRET`; anything else is a 404, so the route
 * does not advertise itself. With DRIP_ENABLED unset it answers `{ran:false,reason:"disabled"}`
 * and does nothing at all (no database read, no mail).
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(given, `Bearer ${secret}`)) return new Response("not found", { status: 404 });

  try {
    return Response.json(await runDripForDefaultTenant());
  } catch (e) {
    console.error("[drip] run failed:", e);
    return Response.json({ ran: false, reason: "error" }, { status: 500 });
  }
}
