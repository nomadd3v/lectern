// Interactive (fillable) worksheet: the STUDENT-SAFE form spec, the staff-only KEY, and the pure
// helpers that read a student's answers (progress, readable text). Pure (no app imports).
//
// The form is built from the same Worksheet + seed as renderWorksheet, using the same shuffle
// seeds, so what a student sees interactively always agrees with the printed markdown and the key.
// The seed must be the ORIGINAL model title (not the instructor-edited assignment title).
//
// Answer shape per activity index n (answers[String(n)]):
//   text types / fill_blank / word_scramble: string[]      (one per prompt / blank / word)
//   matching / circle_answer:                (number|null)[] (chosen display index per item)
//   sequencing:                              number[] | null (display indexes in the student's order)
//   true_false:                              {v?: boolean, fix?: string}[]
//   scripture_lookup:                        {says?: string, connects?: string}[]
//   compare_contrast:                        string[][]      (rows x 2)
//   memory_verse / essay / take_home:        string
//   draw_and_tell:                           {draw?: string (storage path), tell?: string}
import { shuffledOrder, scrambleWord, type Activity, type Worksheet, type RenderOpts } from "./worksheet.ts";
import type { ActivityType } from "./presets/types.ts";

export type TextType = "short_answer" | "word_study" | "case_study" | "discussion" | "application" | "reflection" | "prayer";
type Base = { title: string; hint?: string };

export type FormActivity =
  | (Base & {
      type: TextType;
      prompts: string[];
      scenario?: string;
      term?: string;
      original?: string;
      gloss?: string;
    })
  | (Base & { type: "fill_blank"; wordBank?: string[]; items: { before: string; after: string }[] })
  | (Base & { type: "matching"; lefts: string[]; rights: string[] })
  | (Base & { type: "sequencing"; items: string[] })
  | (Base & { type: "true_false"; statements: string[] })
  | (Base & { type: "scripture_lookup"; items: { reference: string; prompt: string }[] })
  | (Base & { type: "compare_contrast"; subjects: [string, string]; aspects: string[] })
  | (Base & { type: "memory_verse"; reference: string; text?: string; task: string })
  | (Base & { type: "essay"; prompt: string; points?: string[]; words?: number })
  | (Base & { type: "draw_and_tell"; drawPrompt: string; tellPrompt: string })
  | (Base & { type: "word_scramble"; items: { scrambled: string; hint: string }[] })
  | (Base & { type: "circle_answer"; items: { prompt: string; choices: string[] }[] })
  | (Base & { type: "take_home"; forParent: string; conversation: string[]; activity: string; prayer?: string });

export type WorksheetForm = { v: 1; intro: string; leaderRead: boolean; activities: FormActivity[] };

export type KeyKind = "blank" | "match" | "order" | "tf" | "choice" | "open";
export type KeyEntry = { kind: KeyKind; answers: (string | number | boolean | null)[] };
/** Staff-only. Keyed by activity index as a string. The RPC grades every kind except "open". */
export type WorksheetKey = Record<string, KeyEntry>;

export type Answers = Record<string, unknown>;
export type CheckResult = { correct: number; total: number; items: Record<string, boolean[]> };

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  short_answer: "Short answer",
  fill_blank: "Fill in the blanks",
  matching: "Matching",
  sequencing: "Put it in order",
  true_false: "True or false",
  scripture_lookup: "Scripture lookup",
  compare_contrast: "Compare and contrast",
  word_study: "Word study",
  case_study: "Case study",
  discussion: "Discussion",
  application: "Personal application",
  reflection: "Reflection",
  memory_verse: "Memory verse",
  prayer: "Prayer",
  essay: "Essay",
  draw_and_tell: "Draw and tell",
  word_scramble: "Word scramble",
  circle_answer: "Circle the right answer",
  take_home: "Take-home for parents and leaders",
};

export type FormOpts = Pick<RenderOpts, "leaderRead" | "essayWords"> & { seed: string };

/** Build the student-safe form and the staff key from the same worksheet and seed. */
export function buildForm(w: Worksheet, opts: FormOpts): { form: WorksheetForm; key: WorksheetKey } {
  const { seed } = opts;
  const leader = Boolean(opts.leaderRead);
  const key: WorksheetKey = {};
  const activities: FormActivity[] = w.activities.map((a: Activity, n): FormActivity => {
    const title = a.title?.trim() || ACTIVITY_LABELS[a.type];
    const k = String(n);
    switch (a.type) {
      case "short_answer":
      case "word_study":
      case "case_study":
      case "discussion":
      case "application":
      case "reflection":
      case "prayer": {
        key[k] = { kind: "open", answers: a.items.map((i) => i.answer ?? null) };
        const hint =
          a.type === "short_answer" ? "Answer each in two to four sentences."
          : a.type === "discussion" ? "Talk these over with your group, then write down one thing you heard."
          : a.type === "application" ? "Be specific. Write what you will actually do."
          : a.type === "prayer" ? (leader ? "Pray together. Let each child add a word or two." : "Pray, or write a short prayer of your own.")
          : undefined;
        return {
          type: a.type,
          title,
          hint,
          prompts: a.items.map((i) => i.prompt),
          ...(a.type === "case_study" ? { scenario: a.scenario } : {}),
          ...(a.type === "word_study" ? { term: a.term, original: a.original, gloss: a.gloss } : {}),
        };
      }
      case "fill_blank": {
        key[k] = { kind: "blank", answers: a.items.map((i) => i.answer) };
        const order = shuffledOrder(a.items.length, `${seed}:bank${n}`);
        return {
          type: "fill_blank",
          title,
          hint: "Fill in each blank.",
          wordBank: a.wordBank ? order.map((i) => a.items[i].answer) : undefined,
          items: a.items.map((i) => {
            const m = /_{2,}/.exec(i.sentence);
            return m
              ? { before: i.sentence.slice(0, m.index), after: i.sentence.slice(m.index + m[0].length).replace(/_{2,}/g, "____") }
              : { before: `${i.sentence} `, after: "" };
          }),
        };
      }
      case "matching": {
        const order = shuffledOrder(a.pairs.length, `${seed}:m${n}`);
        key[k] = { kind: "match", answers: a.pairs.map((_, i) => order.indexOf(i)) };
        return {
          type: "matching",
          title,
          hint: "Choose the item on the right that goes with each one on the left.",
          lefts: a.pairs.map((p) => p.left),
          rights: order.map((i) => a.pairs[i].right),
        };
      }
      case "sequencing": {
        const order = shuffledOrder(a.items.length, `${seed}:s${n}`);
        // Display position d shows original item order[d]. The right answer lists display
        // positions from first to last: where original item 0 sits, then item 1, and so on.
        key[k] = { kind: "order", answers: a.items.map((_, i) => order.indexOf(i)) };
        return {
          type: "sequencing",
          title,
          hint: a.prompt?.trim() || "Put these in order, first to last.",
          items: order.map((i) => a.items[i]),
        };
      }
      case "true_false":
        key[k] = { kind: "tf", answers: a.items.map((i) => i.answer) };
        return {
          type: "true_false",
          title,
          hint: "Choose True or False. If it is false, rewrite it so it is true.",
          statements: a.items.map((i) => i.statement),
        };
      case "scripture_lookup":
        key[k] = { kind: "open", answers: a.items.map((i) => i.answer ?? null) };
        return {
          type: "scripture_lookup",
          title,
          hint: "Look up each passage. Write what it says in your own words and how it connects.",
          items: a.items.map((i) => ({ reference: i.reference, prompt: i.prompt })),
        };
      case "compare_contrast":
        key[k] = { kind: "open", answers: a.rows.map((r) => `${r.a ?? ""} | ${r.b ?? ""}`) };
        return {
          type: "compare_contrast",
          title,
          hint: "Fill in the table.",
          subjects: [a.subjectA, a.subjectB],
          aspects: a.rows.map((r) => r.aspect),
        };
      case "memory_verse":
        key[k] = { kind: "open", answers: [a.text ?? null] };
        return { type: "memory_verse", title, reference: a.reference, text: a.text, task: a.task };
      case "essay":
        key[k] = { kind: "open", answers: [] };
        return { type: "essay", title, prompt: a.prompt, points: a.points, words: opts.essayWords };
      case "draw_and_tell":
        key[k] = { kind: "open", answers: [a.leaderNote ?? null] };
        return { type: "draw_and_tell", title, drawPrompt: a.drawPrompt, tellPrompt: a.tellPrompt };
      case "word_scramble":
        key[k] = { kind: "blank", answers: a.items.map((i) => i.word.toUpperCase()) };
        return {
          type: "word_scramble",
          title,
          hint: "Unscramble each word.",
          items: a.items.map((i, j) => ({ scrambled: scrambleWord(i.word, `${seed}:w${n}:${j}`), hint: i.hint })),
        };
      case "circle_answer":
        key[k] = { kind: "choice", answers: a.items.map((i) => i.answerIndex) };
        return {
          type: "circle_answer",
          title,
          hint: "Tap the right answer.",
          items: a.items.map((i) => ({ prompt: i.prompt, choices: i.choices })),
        };
      case "take_home":
        return {
          type: "take_home",
          title,
          forParent: a.forParent,
          conversation: a.conversation,
          activity: a.activity,
          prayer: a.prayer,
        };
    }
  });
  return { form: { v: 1, intro: w.intro.trim(), leaderRead: leader, activities }, key };
}

/** Light structural check for a form read back from the database (jsonb is untyped). */
export function asForm(v: unknown): WorksheetForm | null {
  if (!v || typeof v !== "object") return null;
  const f = v as Partial<WorksheetForm>;
  if (f.v !== 1 || !Array.isArray(f.activities)) return null;
  return f as WorksheetForm;
}

// ── reading answers ──────────────────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const filled = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;

/** Answerable units in one activity and how many of them the student has answered. */
export function activityProgress(a: FormActivity, ans: unknown): { answered: number; total: number } {
  const list = arr(ans);
  const count = (total: number, pred: (i: number) => boolean): { answered: number; total: number } => ({
    total,
    answered: Array.from({ length: total }, (_, i) => i).filter(pred).length,
  });
  switch (a.type) {
    case "fill_blank":
    case "word_scramble":
      return count(a.items.length, (i) => filled(list[i]));
    case "matching":
      return count(a.lefts.length, (i) => typeof list[i] === "number");
    case "sequencing":
      return { total: 1, answered: Array.isArray(ans) && ans.length === a.items.length ? 1 : 0 };
    case "true_false":
      return count(a.statements.length, (i) => typeof (list[i] as { v?: unknown } | undefined)?.v === "boolean");
    case "scripture_lookup":
      return count(a.items.length, (i) => {
        const r = list[i] as { says?: unknown; connects?: unknown } | undefined;
        return filled(r?.says) || filled(r?.connects);
      });
    case "compare_contrast":
      return count(a.aspects.length * 2, (i) => filled(arr(list[Math.floor(i / 2)])[i % 2]));
    case "memory_verse":
    case "essay":
      return { total: 1, answered: filled(ans) ? 1 : 0 };
    case "draw_and_tell": {
      const d = (ans ?? {}) as { draw?: unknown; tell?: unknown };
      return { total: 2, answered: (filled(d.draw) ? 1 : 0) + (filled(d.tell) ? 1 : 0) };
    }
    case "circle_answer":
      return count(a.items.length, (i) => typeof list[i] === "number");
    case "take_home":
      return { total: 0, answered: 0 };
    default:
      return count(a.prompts.length, (i) => filled(list[i]));
  }
}

export function worksheetProgress(form: WorksheetForm, answers: Answers): { answered: number; total: number } {
  let answered = 0;
  let total = 0;
  form.activities.forEach((a, n) => {
    const p = activityProgress(a, answers[String(n)]);
    answered += p.answered;
    total += p.total;
  });
  return { answered, total };
}

const letter = (i: number): string => String.fromCharCode(65 + i);

/** A readable plain-text rendering of the student's answers (becomes submissions.body_text). */
export function answersToText(form: WorksheetForm, answers: Answers): string {
  const out: string[] = [];
  form.activities.forEach((a, n) => {
    const ans = answers[String(n)];
    const list = arr(ans);
    const head = `${n + 1}. ${a.title}`;
    const lines: string[] = [];
    const blank = (s: unknown): string => (filled(s) ? str(s).trim() : "(no answer)");
    switch (a.type) {
      case "fill_blank":
        a.items.forEach((it, i) => lines.push(`${i + 1}. ${it.before}[${blank(list[i])}]${it.after}`));
        break;
      case "matching":
        a.lefts.forEach((l, i) => {
          const c = list[i];
          lines.push(`${i + 1}. ${l} -> ${typeof c === "number" && a.rights[c] ? `${letter(c)}. ${a.rights[c]}` : "(no answer)"}`);
        });
        break;
      case "sequencing":
        if (Array.isArray(ans) && ans.length === a.items.length)
          (ans as number[]).forEach((d, i) => lines.push(`${i + 1}. ${a.items[d] ?? "?"}`));
        else lines.push("(no answer)");
        break;
      case "true_false":
        a.statements.forEach((s, i) => {
          const r = (list[i] ?? {}) as { v?: boolean; fix?: string };
          const v = typeof r.v === "boolean" ? (r.v ? "True" : "False") : "(no answer)";
          lines.push(`${i + 1}. ${s} -> ${v}${r.v === false && filled(r.fix) ? `. Corrected: ${r.fix!.trim()}` : ""}`);
        });
        break;
      case "scripture_lookup":
        a.items.forEach((it, i) => {
          const r = (list[i] ?? {}) as { says?: string; connects?: string };
          lines.push(`${i + 1}. ${it.reference}: ${it.prompt}\n   What it says: ${blank(r.says)}\n   How it connects: ${blank(r.connects)}`);
        });
        break;
      case "compare_contrast":
        a.aspects.forEach((asp, i) => {
          const r = arr(list[i]);
          lines.push(`${asp}: ${a.subjects[0]}: ${blank(r[0])} / ${a.subjects[1]}: ${blank(r[1])}`);
        });
        break;
      case "memory_verse":
        lines.push(`${a.reference}: ${blank(ans)}`);
        break;
      case "essay":
        lines.push(blank(ans));
        break;
      case "draw_and_tell": {
        const d = (ans ?? {}) as { draw?: string; tell?: string };
        lines.push(`Drawing: ${filled(d.draw) ? "(attached)" : "(none)"}`, `Tell: ${blank(d.tell)}`);
        break;
      }
      case "word_scramble":
        a.items.forEach((it, i) => lines.push(`${i + 1}. ${it.scrambled} -> ${blank(list[i])}`));
        break;
      case "circle_answer":
        a.items.forEach((it, i) => {
          const c = list[i];
          lines.push(`${i + 1}. ${it.prompt} -> ${typeof c === "number" && it.choices[c] ? `(${letter(c)}) ${it.choices[c]}` : "(no answer)"}`);
        });
        break;
      case "take_home":
        if (filled(ans)) lines.push(str(ans).trim());
        else return;
        break;
      default:
        a.prompts.forEach((p, i) => lines.push(`${i + 1}. ${p}\n   ${blank(list[i])}`));
    }
    out.push([head, ...lines].join("\n"));
  });
  return out.join("\n\n");
}

/** TS mirror of the SQL grader in submit_worksheet, used by tests to keep the two honest. */
export function checkAnswers(form: WorksheetForm, key: WorksheetKey, answers: Answers): CheckResult {
  const norm = (v: unknown): string => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const items: Record<string, boolean[]> = {};
  let correct = 0;
  let total = 0;
  form.activities.forEach((_, n) => {
    const e = key[String(n)];
    if (!e || e.kind === "open") return;
    const list = arr(answers[String(n)]);
    const res = e.answers.map((want, i) => {
      const got = e.kind === "tf" ? (list[i] as { v?: unknown } | undefined)?.v : list[i];
      return got !== undefined && got !== null && norm(got) === norm(want);
    });
    items[String(n)] = res;
    total += res.length;
    correct += res.filter(Boolean).length;
  });
  return { correct, total, items };
}

// ── per-attempt display order ────────────────────────────────────────────────

export type AttemptSeed = { studentId: string; assignmentId: string; attempt: number };

/**
 * On-screen order for `n` items of one activity part. Display position d shows stable item
 * perm[d]. Answers are ALWAYS stored by the stable index, never by d, so grading and the staff
 * key do not depend on this order. A new attempt (retry) or another student gets a fresh order.
 * Never the identity for n >= 2. The printable version ignores this and keeps the canonical order.
 */
export function attemptOrder(n: number, s: AttemptSeed, scope: string): number[] {
  if (n < 2) return Array.from({ length: n }, (_, i) => i);
  return shuffledOrder(n, `${s.studentId}:${s.assignmentId}:${s.attempt}:${scope}`);
}

// ── per-item rows (print view and the instructor's side-by-side review) ───────

export type ReviewRow = {
  prompt: string;
  /** What the student wrote or chose ("" when blank). */
  answer: string;
  /** The staff key's answer for this row (staff view only). */
  key?: string;
  /** Auto-check result for this row, when the item is objective and was graded. */
  ok?: boolean;
};

/**
 * Flatten one activity into rows. `entry` and `flags` are staff-only: pass them only on staff
 * pages. Rows follow the canonical (form) order, so this also drives the printable version.
 */
export function activityRows(a: FormActivity, ans: unknown, entry?: KeyEntry, flags?: boolean[]): ReviewRow[] {
  const list = arr(ans);
  const k = entry?.answers ?? [];
  const keyStr = (i: number): string | undefined => (k[i] === null || k[i] === undefined ? undefined : String(k[i]));
  const s = (v: unknown): string => (filled(v) ? str(v).trim() : "");
  switch (a.type) {
    case "fill_blank":
      return a.items.map((it, i) => ({ prompt: `${it.before}____${it.after}`.trim(), answer: s(list[i]), key: keyStr(i), ok: flags?.[i] }));
    case "word_scramble":
      return a.items.map((it, i) => ({ prompt: `${it.scrambled} (${it.hint})`, answer: s(list[i]), key: keyStr(i), ok: flags?.[i] }));
    case "matching":
      return a.lefts.map((l, i) => ({
        prompt: l,
        answer: typeof list[i] === "number" ? (a.rights[list[i] as number] ?? "") : "",
        key: typeof k[i] === "number" ? a.rights[k[i] as number] : undefined,
        ok: flags?.[i],
      }));
    case "sequencing": {
      const mine = Array.isArray(ans) ? (ans as number[]).map((d) => a.items[d] ?? "?").join("  >  ") : "";
      const want = k.length ? k.map((d) => a.items[d as number] ?? "?").join("  >  ") : undefined;
      return [{ prompt: "Order", answer: mine, key: want, ok: flags ? flags.every(Boolean) : undefined }];
    }
    case "true_false":
      return a.statements.map((st, i) => {
        const r = (list[i] ?? {}) as { v?: boolean; fix?: string };
        const mine = typeof r.v === "boolean" ? (r.v ? "True" : "False") : "";
        return {
          prompt: st,
          answer: mine + (r.v === false && filled(r.fix) ? `. Corrected: ${r.fix!.trim()}` : ""),
          key: typeof k[i] === "boolean" ? (k[i] ? "True" : "False") : undefined,
          ok: flags?.[i],
        };
      });
    case "circle_answer":
      return a.items.map((it, i) => ({
        prompt: it.prompt,
        answer: typeof list[i] === "number" ? (it.choices[list[i] as number] ?? "") : "",
        key: typeof k[i] === "number" ? it.choices[k[i] as number] : undefined,
        ok: flags?.[i],
      }));
    case "scripture_lookup":
      return a.items.map((it, i) => {
        const r = (list[i] ?? {}) as { says?: string; connects?: string };
        return {
          prompt: `${it.reference}: ${it.prompt}`,
          answer: [s(r.says) && `What it says: ${s(r.says)}`, s(r.connects) && `How it connects: ${s(r.connects)}`].filter(Boolean).join("\n"),
          key: keyStr(i),
        };
      });
    case "compare_contrast":
      return a.aspects.map((asp, i) => {
        const r = arr(list[i]);
        return {
          prompt: `${asp} (${a.subjects[0]} | ${a.subjects[1]})`,
          answer: [s(r[0]), s(r[1])].some(Boolean) ? `${s(r[0])} | ${s(r[1])}` : "",
          key: keyStr(i),
        };
      });
    case "memory_verse":
      return [{ prompt: a.reference, answer: s(ans), key: keyStr(0) }];
    case "essay":
      return [{ prompt: a.prompt, answer: s(ans) }];
    case "draw_and_tell": {
      const d = (ans ?? {}) as { draw?: string; tell?: string };
      return [
        { prompt: a.drawPrompt, answer: filled(d.draw) ? "(drawing attached)" : "", key: keyStr(0) },
        { prompt: a.tellPrompt, answer: s(d.tell) },
      ];
    }
    case "take_home":
      return [{ prompt: "Notes", answer: s(ans) }];
    default:
      return a.prompts.map((p, i) => ({ prompt: p, answer: s(list[i]), key: keyStr(i) }));
  }
}
