// Route handler for `/api/cron/finish-reminder`.
import { type NextRequest } from "next/server";
import { safeEqual } from "@/lib/safe-equal";
import { runFinishRemindersForDefaultTenant } from "@/lib/finish-reminder-run";

/**
 * Vercel Cron (vercel.json, hourly) -> same-day "finish your application" reminder.
 * Same gate as /api/cron/drip: anything without `Bearer $CRON_SECRET` is a 404, and with
 * DRIP_ENABLED unset it answers `{ran:false,reason:"disabled"}` and touches nothing.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(given, `Bearer ${secret}`)) return new Response("not found", { status: 404 });

  try {
    const result = await runFinishRemindersForDefaultTenant();
    if (result.sent || result.failed) console.log("[finish-reminder]", JSON.stringify(result));
    return Response.json(result);
  } catch (e) {
    console.error("[finish-reminder] run failed:", e);
    return Response.json({ ran: false, reason: "error" }, { status: 500 });
  }
}
