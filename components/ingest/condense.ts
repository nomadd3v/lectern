// Client driver for the condense pass (study notes from a lecture transcript):
// chunk the text, run condenseLessonChunk per chunk with small concurrency,
// reassemble in order. Mirrors components/ingest/polish.ts. The notes are the
// joined chunk notes — no separate merge call (one more model call over the
// whole notes would re-read everything for little gain; chunk headings follow
// the lecturer's own topic changes, which is the order students want).

import { condenseLessonChunk } from "@/lib/actions/ingest";
import { AI_MAX_INPUT_CHARS } from "@/lib/ai/limits";
import { designChunks } from "@/lib/ai/preprocess";

const CONDENSE_CONCURRENCY = 3;
// ~6k chars per chunk. A 90-minute class is ~75-80k chars (about 13 chunks);
// the cap below follows the spend guard's ceiling, not a second magic number:
// AI_MAX_INPUT_CHARS / chunk size, plus slack for boundary-driven short chunks.
const CONDENSE_CHUNK_CHARS = 6_000;
export const MAX_CONDENSE_CHUNKS = Math.ceil(AI_MAX_INPUT_CHARS / CONDENSE_CHUNK_CHARS) + 10;

export async function runCondense(
  courseId: string,
  text: string,
  onProgress: (done: number, total: number) => void,
  presetKey?: string
): Promise<{
  markdown?: string;
  /** Chunks the model refused or garbled — left OUT of the notes (never raw transcript). */
  skipped?: number;
  error?: string;
}> {
  if (text.length > AI_MAX_INPUT_CHARS) {
    return {
      error: `This transcript is too long to condense in one go (${Math.round(text.length / 1000)}k characters; the limit is ${AI_MAX_INPUT_CHARS / 1000}k). Condense it in two parts.`,
    };
  }
  const chunks = designChunks(text, CONDENSE_CHUNK_CHARS);
  if (chunks.length > MAX_CONDENSE_CHUNKS) {
    return {
      error: `This transcript is too long to condense in one go (${chunks.length} sections, limit ${MAX_CONDENSE_CHUNKS}).`,
    };
  }
  onProgress(0, chunks.length);
  const results: string[] = new Array(chunks.length).fill("");
  let done = 0;
  let cursor = 0;
  let skipped = 0;
  let failed: string | null = null;

  async function worker(): Promise<void> {
    while (cursor < chunks.length && failed === null) {
      const at = cursor++;
      try {
        const res = await condenseLessonChunk({ courseId, chunk: chunks[at], presetKey });
        if (res.error) {
          failed = res.error;
          return;
        }
        if (res.skipped) skipped++;
        else if (res.markdown) results[at] = res.markdown;
      } catch (e) {
        failed = e instanceof Error ? e.message : "The condense pass failed.";
        return;
      }
      done++;
      onProgress(done, chunks.length);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONDENSE_CONCURRENCY, chunks.length) }, worker)
  );
  if (failed) return { error: failed };
  const markdown = results.filter(Boolean).join("\n\n");
  if (!markdown) {
    return {
      error:
        skipped === chunks.length
          ? "The AI declined this transcript — nothing was changed."
          : "No study notes could be drawn from this text.",
    };
  }
  return { markdown, skipped: skipped || undefined };
}
