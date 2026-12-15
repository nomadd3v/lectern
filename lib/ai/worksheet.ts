// Pure helpers for the copyright quote guard. The structured worksheet itself lives in
// lib/curriculum/worksheet.ts. No imports: e2e/vitest load this from plain Node.

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/**
 * How many words of `output` sit inside a run of >= `n` consecutive words that
 * also appears verbatim in `source`. Quoting policy for copyrighted sources
 *: questions and worksheets may be GENERATED from a book,
 * but must not reproduce more than a few short quoted lines.
 */
export function verbatimWords(output: string, source: string, n = 7): number {
  const src = words(source);
  const grams = new Set<string>();
  for (let i = 0; i + n <= src.length; i++) grams.add(src.slice(i, i + n).join(" "));
  const out = words(output);
  const covered = new Array<boolean>(out.length).fill(false);
  for (let i = 0; i + n <= out.length; i++) {
    if (grams.has(out.slice(i, i + n).join(" "))) {
      for (let j = i; j < i + n; j++) covered[j] = true;
    }
  }
  return covered.filter(Boolean).length;
}

/** Budget: roughly three short quoted lines. */
export const MAX_VERBATIM_WORDS = 45;
