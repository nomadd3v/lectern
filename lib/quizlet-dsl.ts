/**
 * Pure parser for the bespoke `:::quizlet` DSL body (authoring-v2 P2.3).
 *
 * Locked decision 4 + ADR-006 fix F3: quizlet questions are an UNGRADED,
 * in-lesson knowledge check whose payload lives INLINE in lesson markdown.
 * The body is parsed HERE, by app code — NEVER through the markdown/remark AST
 * (which would mangle option markers and colons). The renderer
 * (`components/quizlet.tsx`) and, later, the sibling editor's serializer may
 * both reuse this function — it is deliberately dependency-free and pure (no
 * fetch, no supabase, no storage, no side effects) so it can run anywhere and
 * so the e2e "never-persists" static assertion holds.
 *
 * DSL shape (one block, 1–3 questions):
 *
 *   Q: What did Paul tell Timothy to do?
 *   - Study to show himself approved
 *   - * Rightly divide the word of truth
 *   - Argue about words
 *   Explain: 2 Timothy 2:15 — a workman who need not be ashamed.
 *
 * Rules (tolerant by design):
 *   - `Q:` (also `Q1:` / `Q1.`) starts a question; the rest is the prompt.
 *   - `- text` is an option; a `*` right after the dash (`- * text`) OR a
 *     trailing ` *` marks the correct option.
 *   - `Explain:` sets the current question's explanation.
 *   - A question is kept only if it has a prompt, >= 2 options, and exactly a
 *     marked correct option. Malformed questions are dropped, not thrown.
 *   - At most 3 questions are returned.
 */

export interface QuizletQuestion {
  prompt: string;
  options: string[];
  /** Index into `options` of the correct answer. */
  correctIndex: number;
  explanation: string;
}

const Q_RE = /^Q\s*\d*\s*[:.]\s*(.*)$/i;
const EXPLAIN_RE = /^Explain\s*:\s*(.*)$/i;
const OPTION_RE = /^-\s*(\*\s*)?(.+?)\s*$/;

interface Draft {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

function finalize(draft: Draft | null): QuizletQuestion | null {
  if (!draft) return null;
  const prompt = draft.prompt.trim();
  if (!prompt) return null;
  if (draft.options.length < 2) return null;
  if (draft.correctIndex < 0 || draft.correctIndex >= draft.options.length) return null;
  return {
    prompt,
    options: draft.options,
    correctIndex: draft.correctIndex,
    explanation: draft.explanation.trim(),
  };
}

export function parseQuizlet(body: string): QuizletQuestion[] {
  const out: QuizletQuestion[] = [];
  let draft: Draft | null = null;

  const push = () => {
    const q = finalize(draft);
    if (q) out.push(q);
    draft = null;
  };

  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    const qMatch = Q_RE.exec(line);
    if (qMatch) {
      push();
      draft = { prompt: qMatch[1] ?? "", options: [], correctIndex: -1, explanation: "" };
      continue;
    }

    if (!draft) continue; // stray text before the first Q: — ignore

    const eMatch = EXPLAIN_RE.exec(line);
    if (eMatch) {
      draft.explanation = draft.explanation
        ? `${draft.explanation} ${eMatch[1]}`.trim()
        : eMatch[1];
      continue;
    }

    const oMatch = OPTION_RE.exec(line);
    if (oMatch) {
      let text = oMatch[2];
      let correct = Boolean(oMatch[1]);
      // Tolerate a trailing `*` marker too (e.g. "- Rightly divide *").
      if (!correct && /\s\*$/.test(text)) {
        correct = true;
        text = text.replace(/\s\*$/, "").trim();
      }
      // `\*` un-escapes to a literal leading star (the serializer escapes
      // option text that genuinely starts with `*` so it can't read as the
      // correct-marker — QA 2026-07-19 edge case).
      text = text.replace(/^\\\*/, "*");
      draft.options.push(text);
      if (correct) draft.correctIndex = draft.options.length - 1;
      continue;
    }

    // Plain continuation line: extend the prompt (pre-options) or the
    // explanation (post-options). Keeps loosely-formatted payloads usable.
    if (draft.options.length === 0) {
      draft.prompt = `${draft.prompt} ${line}`.trim();
    } else {
      draft.explanation = `${draft.explanation} ${line}`.trim();
    }
  }
  push();

  return out.slice(0, 3);
}
