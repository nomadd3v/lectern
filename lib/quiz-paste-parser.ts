/**
 * Pure, unit-testable parser for the paste-a-quiz importer (P1.9).
 *
 * Ports the recognizer logic of `parseQuizText` from
 * a design note (not included) byte-for-byte (block splitting,
 * option-letter/star detection, Answer: line handling, True/False
 * detection) — that function is tested, approved parser logic. Two
 * additive changes beyond the mockup:
 *
 *  1. The numbered-prefix strip also recognizes `Q1:` / `Q1.` / `Q1)`
 *     (mockup only handled `1.` / `1)`).
 *  2. Instead of silently dropping blocks that don't parse cleanly (the
 *     mockup's behavior — fine for a fake-state demo), every block that
 *     produces a prompt is returned with a `confidence` + `reasons` so a
 *     review UI can flag it instead of losing it silently.
 */

export type QuestionKind = "multiple_choice" | "true_false";

export type ParsedQuestion = {
  prompt: string;
  kind: QuestionKind;
  options: string[];
  /** Index into `options`, or -1 if no correct answer could be determined. */
  correctIndex: number;
  confidence: "high" | "low";
  /** Human-readable reasons the row was flagged low-confidence (empty when high). */
  reasons: string[];
};

// `1.` / `1)` / `Q1:` / `Q1.` / `Q1)` / `Question 1:`-style prefixes (the
// word form also tolerates `.`/`)`/bare — QA 2026-07-19: "Question 1:" prompts
// merged into one block because the prefix went unrecognized).
const NUMBERED_PREFIX = /^(?:\d+[.)]|q\d+[:.)]|question\s+\d+\s*[:.)]?)\s*/i;
const ANSWER_LINE = /^answer\s*[:-]\s*(.+)$/i;
const OPTION_LINE = /^\*?\s*([a-fA-F])[.)]\s*(.+)$/;
const TF_MARKER = /\(true\s*\/\s*false\)/i;

/** A row that can never be submitted as-is (too few options, no answer). */
export function canInclude(q: ParsedQuestion): boolean {
  if (q.kind === "true_false")
    return q.options.length === 2 && q.correctIndex >= 0;
  return q.options.length >= 2 && q.correctIndex >= 0;
}

export function parseQuizText(text: string): ParsedQuestion[] {
  // Blank lines separate questions, but pastes from Word/Docs often have
  // none — a numbered line (1. / 2) / Q3:) always starts a new question too.
  const normalized = text
    .split("\n")
    .map((l) => (NUMBERED_PREFIX.test(l.trim()) ? "\n" + l : l))
    .join("\n");
  const blocks = normalized
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const out: ParsedQuestion[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) continue;

    let prompt = lines[0].replace(NUMBERED_PREFIX, "");
    const opts: string[] = [];
    let correct = -1;
    let answerLine: string | null = null;

    for (let j = 1; j < lines.length; j++) {
      const l = lines[j];
      const am = l.match(ANSWER_LINE);
      if (am) {
        answerLine = am[1].trim();
        continue;
      }
      const m = l.match(OPTION_LINE);
      if (m) {
        let label = m[2].trim();
        const starred =
          /^\*/.test(l) || /^\*/.test(label) || /\*\s*$/.test(label);
        label = label
          .replace(/^\*\s*/, "")
          .replace(/\*\s*$/, "")
          .trim();
        if (starred) correct = opts.length;
        opts.push(label);
      } else if (opts.length === 0) {
        prompt += " " + l;
      }
    }
    prompt = prompt.trim();

    const looksTf =
      TF_MARKER.test(prompt) ||
      (opts.length === 0 &&
        !!answerLine &&
        /^(true|false)$/i.test(answerLine));

    if (looksTf) {
      const tfPrompt = prompt.replace(TF_MARKER, " ").trim();
      const correctIndex =
        answerLine && /^false$/i.test(answerLine) ? 1 : 0;
      const reasons: string[] = [];
      if (!answerLine) {
        reasons.push(
          "No answer marked — guessed True, please check this one"
        );
      }
      out.push({
        prompt: tfPrompt,
        kind: "true_false",
        options: ["True", "False"],
        correctIndex,
        confidence: reasons.length === 0 ? "high" : "low",
        reasons,
      });
      continue;
    }

    if (answerLine && correct < 0) {
      if (/^[a-fA-F]$/.test(answerLine)) {
        const li = answerLine.toUpperCase().charCodeAt(0) - 65;
        if (li < opts.length) correct = li;
      } else {
        const idx = opts.findIndex(
          (o) => o.toLowerCase() === answerLine!.toLowerCase()
        );
        if (idx >= 0) correct = idx;
      }
    }

    const reasons: string[] = [];
    if (opts.length < 2) reasons.push("Fewer than two answer choices found");
    if (correct < 0) {
      reasons.push(
        "No correct answer detected — mark one with * or add an Answer: line"
      );
    }

    out.push({
      prompt,
      kind: "multiple_choice",
      options: opts,
      correctIndex: correct,
      confidence: reasons.length === 0 ? "high" : "low",
      reasons,
    });
  }

  return out;
}
