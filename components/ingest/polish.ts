// Shared client driver for the design pass (a design note (not included)):
// chunk the text, run polishLessonChunk per chunk with small concurrency, and
// reassemble in order. Any chunk failure fails the whole polish — callers keep
// their original text, nothing partial ever lands.

import { polishLessonChunk } from "@/lib/actions/ingest";
import { designChunks } from "@/lib/ai/preprocess";

// A chunk is minutes of model wall time — 2-wide roughly halves a long
// document's polish without leaning on provider rate limits.
const POLISH_CONCURRENCY = 2;
const MAX_POLISH_CHUNKS = 30;

export async function runPolish(
  courseId: string,
  text: string,
  onProgress: (done: number, total: number) => void
): Promise<{
  markdown?: string;
  /** Chunks the model refused (stochastic) — left as raw text in the result. */
  fallbacks?: number;
  error?: string;
}> {
  const chunks = designChunks(text);
  // Per-import spend cap: one model call per ~5k chars; a book-length source
  // must be imported a chapter at a time (ADR-007 addendum 2026-12-10).
  if (chunks.length > MAX_POLISH_CHUNKS) {
    return {
      error: `This document is too long to polish in one go (${chunks.length} sections, limit ${MAX_POLISH_CHUNKS}). Import one chapter or section at a time.`,
    };
  }
  onProgress(0, chunks.length);
  const results: string[] = new Array(chunks.length);
  let done = 0;
  let cursor = 0;
  let fallbacks = 0;
  let failed: string | null = null;

  async function worker(): Promise<void> {
    while (cursor < chunks.length && failed === null) {
      const at = cursor++;
      try {
        const res = await polishLessonChunk({ courseId, chunk: chunks[at] });
        if (res.error || !res.markdown) {
          failed = res.error ?? "The design pass failed.";
          return;
        }
        if (res.fallback) fallbacks++;
        results[at] = res.markdown;
      } catch (e) {
        failed = e instanceof Error ? e.message : "The design pass failed.";
        return;
      }
      done++;
      onProgress(done, chunks.length);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(POLISH_CONCURRENCY, chunks.length) }, worker)
  );
  if (failed) return { error: failed };
  // All chunks refused = nothing was actually polished — report it as a
  // failure instead of silently returning the input.
  if (fallbacks === chunks.length) {
    return { error: "The AI declined this document — the original text is untouched." };
  }
  return { markdown: results.join("\n\n"), fallbacks };
}
