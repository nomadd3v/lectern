import { shuffledOrder } from "./curriculum/worksheet.ts";

/**
 * Per-attempt shuffle of quiz questions and options. Display-only: grading uses
 * option ids (submit_quiz_attempt), never positions, so this can never change a
 * score. Pure + deterministic: the same (student, quiz, attempt) always yields
 * the same order (stable across reloads), and attempt N differs from N-1.
 */

/** Options that only make sense in their written position stay last, in order. */
const PINNED = /^\s*(all of the above|none of the above|both)\b/i;

export function isPinnedOption(label: string): boolean {
  return PINNED.test(label);
}

/**
 * Order for `attempt` (1-based). Attempt 1 is a shuffle too, not the authored order.
 * Each attempt's order is guaranteed different from the previous attempt's (when n >= 2
 * a bare seed collision is rotated away).
 */
export function attemptOrder(n: number, seed: string, attempt: number): number[] {
  if (n < 2) return Array.from({ length: n }, (_, i) => i);
  let prev: number[] | null = null;
  for (let a = 1; a <= Math.max(1, attempt); a++) {
    let cur = shuffledOrder(n, `${seed}:a${a}`);
    if (prev && cur.every((v, i) => v === prev![i])) cur = [...cur.slice(1), cur[0]];
    prev = cur;
  }
  return prev!;
}

type Opt = { id: string; label: string };
type Q<O extends Opt> = { id: string; options: O[] };

export function shuffleOptions<O extends Opt>(options: O[], seed: string, attempt: number): O[] {
  const movable = options.filter((o) => !isPinnedOption(o.label));
  const pinned = options.filter((o) => isPinnedOption(o.label));
  const order = attemptOrder(movable.length, seed, attempt);
  return [...order.map((i) => movable[i]), ...pinned];
}

/** Questions and each question's options in the order `attempt` displays them. */
export function shuffleQuiz<O extends Opt, T extends Q<O>>(
  questions: T[],
  opts: { studentId: string; quizId: string; attempt: number; enabled: boolean }
): T[] {
  if (!opts.enabled) return questions;
  const base = `${opts.studentId}:${opts.quizId}`;
  const order = attemptOrder(questions.length, `${base}:q`, opts.attempt);
  return order.map((i) => {
    const q = questions[i];
    return { ...q, options: shuffleOptions(q.options, `${base}:o:${q.id}`, opts.attempt) };
  });
}
