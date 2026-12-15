// Per-request AI usage meter. The Anthropic transport reports each model call
// here; the server-side spend guard (lib/ai/spend-guard.ts) wraps an action in
// `runMetered` and reads the totals afterwards. AsyncLocalStorage keeps
// concurrent requests on one Fluid-compute instance apart. Plain Node only (no
// next/headers, no server-only): provider.ts is imported by the e2e script.

import { AsyncLocalStorage } from "node:async_hooks";

export type Usage = {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  model: string | null;
};

/** USD per million tokens [input, output]; verified 2026-12-10 (claude-api). */
const PRICE: Record<string, [number, number]> = {
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

const store = new AsyncLocalStorage<Usage>();

export function meterRecord(model: string, inputTokens: number, outputTokens: number): void {
  const u = store.getStore();
  if (!u) return;
  const [pin, pout] = PRICE[model] ?? [3, 15]; // unknown model: price high
  u.calls += 1;
  u.inputTokens += inputTokens;
  u.outputTokens += outputTokens;
  u.costUsd += (inputTokens * pin + outputTokens * pout) / 1_000_000;
  u.model = u.model && u.model !== model ? "mixed" : model;
}

export async function runMetered<T>(
  fn: () => Promise<T>
): Promise<{ result?: T; error?: unknown; usage: Usage }> {
  const usage: Usage = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, model: null };
  try {
    const result = await store.run(usage, fn);
    return { result, usage };
  } catch (error) {
    return { error, usage };
  }
}
