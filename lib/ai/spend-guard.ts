// Library module: spend guard.
import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { AI_MAX_INPUT_CHARS } from "./limits";
import { runMetered } from "./meter";

export { AI_MAX_INPUT_CHARS };

/**
 * Spend guard for the metered AI lane (ADR-007 addendum 2026-12-10).
 *  - per-import input cap: no AI-backed action accepts more than
 *    AI_MAX_INPUT_CHARS of source text (the model call itself clamps harder,
 *    60k chars, in buildPrompt);
 *  - per-day call cap: AI_DAILY_CALL_CAP model calls per rolling 24 h,
 *    tenant-wide, counted from lectern.ai_usage_log (persistent — a
 *    serverless instance cannot hold a counter). Fails CLOSED if the count
 *    cannot be read;
 *  - every guarded action writes one usage row and one JSON log line
 *    ("ai-usage"), so spend is greppable in Vercel logs and queryable in SQL.
 * Simulated lane: no calls, no cost, no guard.
 */
const DEFAULT_DAILY_CALLS = 400;

export class AiBudgetError extends Error {}

type Supa = Awaited<ReturnType<typeof createClient>>;

function dailyCap(): number {
  const n = Number(process.env.AI_DAILY_CALL_CAP);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_DAILY_CALLS;
}

export async function withAiBudget<T>(
  supabase: Supa,
  meta: { task: string; courseId: string; inputChars: number; simulated: boolean },
  fn: () => Promise<T>
): Promise<T> {
  if (meta.simulated) return fn();
  if (meta.inputChars > AI_MAX_INPUT_CHARS) {
    throw new AiBudgetError(
      `This source is too long for one AI pass (${Math.round(meta.inputChars / 1000)}k characters; the limit is ${AI_MAX_INPUT_CHARS / 1000}k). Import one chapter or section at a time.`
    );
  }
  const { data: used, error: capErr } = await supabase.rpc("ai_calls_last_24h");
  if (capErr) {
    console.error(JSON.stringify({ evt: "ai-usage", level: "error", reason: "cap-read-failed", msg: capErr.message }));
    throw new AiBudgetError("AI usage could not be checked, so AI is paused. Try again shortly.");
  }
  const cap = dailyCap();
  if ((used ?? 0) >= cap) {
    console.warn(JSON.stringify({ evt: "ai-usage", level: "warn", reason: "daily-cap", used, cap, task: meta.task }));
    throw new AiBudgetError(
      `The daily AI limit (${cap} model calls) has been reached. It resets on a rolling 24-hour window.`
    );
  }

  const { result, error, usage } = await runMetered(fn);
  const line = {
    evt: "ai-usage",
    task: meta.task,
    course: meta.courseId,
    calls: usage.calls,
    inputChars: meta.inputChars,
    inTok: usage.inputTokens,
    outTok: usage.outputTokens,
    costUsd: Number(usage.costUsd.toFixed(5)),
    model: usage.model,
    ok: error === undefined,
    dayCallsBefore: used ?? 0,
  };
  console.log(JSON.stringify(line));
  if (usage.calls > 0 || error !== undefined) {
    const { error: logErr } = await supabase.from("ai_usage_log").insert({
      course_id: meta.courseId,
      task: meta.task,
      calls: usage.calls,
      input_chars: meta.inputChars,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      cost_usd: Number(usage.costUsd.toFixed(5)),
      model: usage.model,
      ok: error === undefined,
    });
    if (logErr) console.error(JSON.stringify({ evt: "ai-usage", level: "error", reason: "log-insert-failed", msg: logErr.message }));
  }
  if (error !== undefined) throw error;
  return result as T;
}
