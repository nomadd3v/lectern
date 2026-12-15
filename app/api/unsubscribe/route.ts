import { type NextRequest } from "next/server";
import { unsubscribeByToken } from "@/lib/drip-unsubscribe";

/**
 * RFC 8058 one-click unsubscribe: mail clients POST here (List-Unsubscribe-Post header
 * on every drip email). The signed token in the query string is the only credential.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<Response> {
  const ok = await unsubscribeByToken(new URL(request.url).searchParams.get("t"));
  return ok ? Response.json({ unsubscribed: true }) : new Response("invalid link", { status: 400 });
}
