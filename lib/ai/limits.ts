// Single home for the AI input limits (no "server-only": the client UI imports
// these to warn before a long source is silently cut short).

/** What ONE single-call model task actually reads. buildPrompt() slices the
 *  payload to this in BOTH real lanes (anthropic.ts, claude-cli.ts) and
 *  trimForQuizlets() keys off it. Anything longer is dropped from the end. */
export const MODEL_INPUT_CHARS = 60_000;

/** Spend-guard ceiling: no AI-backed action accepts more source text than this
 *  (lib/ai/spend-guard.ts). Chunked lanes (polish, condense) stay under it. */
export const AI_MAX_INPUT_CHARS = 150_000;

/** Echo/upload cap for document text through the ingest server actions
 *  (matches acceptSyllabus.sourceText; keeps responses under Vercel's limits). */
export const TEXT_CAP = 200_000;

/** Share (whole %) of `textLength` that a single-call task will read; 100 when
 *  nothing is cut. Drives the "only the first N% was read" warning. */
export function readFraction(textLength: number): number {
  if (textLength <= MODEL_INPUT_CHARS) return 100;
  return Math.max(1, Math.floor((MODEL_INPUT_CHARS / textLength) * 100));
}
