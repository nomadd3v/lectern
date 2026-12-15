// Structured worksheet: schema (zod), parsing, and rendering to student markdown + instructor key.
// Pure (no app imports) so vitest/e2e load it from plain Node. The model only supplies content;
// shuffles and scrambles are done HERE so the key can never disagree with what students see.
import { z } from "zod";
import type { ActivityType } from "./presets/types.ts";

const s = (max = 600) => z.string().trim().min(1).max(max);
const opt = (max = 600) => z.string().trim().max(max).optional();
const title = z.string().trim().max(80).optional();
const promptItems = z
  .array(z.object({ prompt: s(), answer: opt(800) }))
  .min(1)
  .max(10);

export const activitySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("short_answer"), title, items: promptItems }),
  z.object({
    type: z.literal("fill_blank"),
    title,
    wordBank: z.boolean().optional(),
    items: z.array(z.object({ sentence: s(), answer: s(80) })).min(1).max(10),
  }),
  z.object({
    type: z.literal("matching"),
    title,
    pairs: z.array(z.object({ left: s(120), right: s(200) })).min(2).max(8),
  }),
  z.object({ type: z.literal("sequencing"), title, prompt: opt(300), items: z.array(s(200)).min(3).max(8) }),
  z.object({
    type: z.literal("true_false"),
    title,
    items: z
      .array(z.object({ statement: s(), answer: z.boolean(), correction: opt(400) }))
      .min(2)
      .max(10),
  }),
  z.object({
    type: z.literal("scripture_lookup"),
    title,
    items: z.array(z.object({ reference: s(60), prompt: s(), answer: opt(600) })).min(1).max(6),
  }),
  z.object({
    type: z.literal("compare_contrast"),
    title,
    subjectA: s(80),
    subjectB: s(80),
    rows: z.array(z.object({ aspect: s(120), a: opt(300), b: opt(300) })).min(2).max(6),
  }),
  z.object({
    type: z.literal("word_study"),
    title,
    term: s(80),
    original: opt(80),
    gloss: opt(200),
    items: promptItems,
  }),
  z.object({
    type: z.literal("case_study"),
    title,
    scenario: s(1500),
    items: promptItems,
  }),
  z.object({ type: z.literal("discussion"), title, items: promptItems }),
  z.object({ type: z.literal("application"), title, items: promptItems }),
  z.object({ type: z.literal("reflection"), title, items: promptItems }),
  z.object({ type: z.literal("prayer"), title, items: promptItems }),
  z.object({
    type: z.literal("memory_verse"),
    title,
    reference: s(60),
    text: opt(500),
    task: s(400),
  }),
  z.object({ type: z.literal("essay"), title, prompt: s(1200), points: z.array(s(300)).max(6).optional() }),
  z.object({
    type: z.literal("draw_and_tell"),
    title,
    drawPrompt: s(300),
    tellPrompt: s(300),
    leaderNote: opt(400),
  }),
  z.object({
    type: z.literal("word_scramble"),
    title,
    items: z.array(z.object({ word: z.string().trim().regex(/^[A-Za-z]{3,14}$/), hint: s(200) })).min(2).max(8),
  }),
  z.object({
    type: z.literal("circle_answer"),
    title,
    items: z
      .array(
        z.object({
          prompt: s(300),
          choices: z.array(s(120)).min(2).max(4),
          answerIndex: z.number().int().min(0).max(3),
        })
      )
      .min(1)
      .max(8),
  }),
  z.object({
    type: z.literal("take_home"),
    title,
    forParent: s(600),
    conversation: z.array(s(300)).min(1).max(5),
    activity: s(600),
    prayer: opt(400),
  }),
]);
export type Activity = z.infer<typeof activitySchema>;

export type Worksheet = { title: string; intro: string; activities: Activity[] };

/** Validate raw model activities one by one; invalid ones are dropped and counted. */
export function parseActivities(raw: unknown): { activities: Activity[]; dropped: string[] } {
  const list = Array.isArray(raw) ? raw : [];
  const activities: Activity[] = [];
  const dropped: string[] = [];
  for (const r of list.slice(0, 16)) {
    const p = activitySchema.safeParse(r);
    if (!p.success) {
      dropped.push(`${(r as { type?: string })?.type ?? "?"}: ${p.error.issues[0]?.message ?? "invalid"}`);
      continue;
    }
    const a = p.data;
    if (a.type === "circle_answer") {
      a.items = a.items.filter((i) => i.answerIndex < i.choices.length);
      if (!a.items.length) {
        dropped.push("circle_answer: no valid answerIndex");
        continue;
      }
    }
    activities.push(a);
  }
  return { activities, dropped };
}

/** Every field the model wrote, for the verbatim-quote guard. */
export function worksheetText(w: Worksheet): string {
  const out: string[] = [w.intro];
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(w.activities);
  return out.join(" ");
}

// ── deterministic shuffle ────────────────────────────────────────────────────

function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A permutation of 0..n-1 that is never the identity (n >= 2). */
export function shuffledOrder(n: number, seed: string): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  const rnd = seeded(seed);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  if (n >= 2 && idx.every((v, i) => v === i)) idx.push(idx.shift()!);
  return idx;
}

export function scrambleWord(word: string, seed: string): string {
  const w = word.toUpperCase();
  const letters = w.split("");
  if (new Set(letters).size < 2) return w;
  for (let k = 0; k < 8; k++) {
    const order = shuffledOrder(letters.length, `${seed}:${k}`);
    const out = order.map((i) => letters[i]).join("");
    if (out !== w) return out.split("").join(" ");
  }
  return letters.reverse().join(" ");
}

// ── rendering ────────────────────────────────────────────────────────────────

const BLANK = "\\_\\_\\_\\_\\_\\_\\_\\_";
const LINE = "\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_";
const letter = (i: number): string => String.fromCharCode(65 + i);
const esc = (t: string): string => t.replace(/\|/g, "\\|").replace(/\n+/g, " ");

const LABELS: Record<ActivityType, string> = {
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

export type RenderOpts = {
  /** Pre-readers: a leader reads every prompt aloud. */
  leaderRead?: boolean;
  /** Essay length shown to students, in words. */
  essayWords?: number;
  seed?: string;
};

export type RenderedWorksheet = { studentMd: string; keyMd: string };

export function renderWorksheet(w: Worksheet, opts: RenderOpts = {}): RenderedWorksheet {
  const seed = opts.seed ?? w.title;
  const stu: string[] = [];
  const key: string[] = [];
  const header = opts.leaderRead
    ? "Name: \\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_ &nbsp; Date: \\_\\_\\_\\_\\_\\_\\_\\_\\_\\_"
    : "Name: \\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_\\_ &nbsp; Date: \\_\\_\\_\\_\\_\\_\\_\\_\\_\\_";
  stu.push(header);
  if (w.intro.trim()) stu.push(w.intro.trim());
  if (opts.leaderRead)
    stu.push("> **Leader:** read every prompt aloud. Children answer by circling, pointing, drawing or saying it.");
  key.push(`# Answer key: ${w.title}`);

  w.activities.forEach((a, n) => {
    const heading = `## ${n + 1}. ${a.title?.trim() || LABELS[a.type]}`;
    const sd: string[] = [heading];
    const kd: string[] = [];
    const sd2 = (t: string): number => sd.push(t);
    const num = (arr: string[]): string => arr.map((t, i) => `${i + 1}. ${t}`).join("\n");
    switch (a.type) {
      case "short_answer":
        sd2("_Answer each in two to four sentences._");
        sd2(num(a.items.map((i) => i.prompt)));
        kd.push(num(a.items.map((i) => i.answer ?? "(open response)")));
        break;
      case "fill_blank": {
        sd2("_Fill in each blank._");
        if (a.wordBank) {
          const order = shuffledOrder(a.items.length, `${seed}:bank${n}`);
          sd2(`**Word bank:** ${order.map((i) => a.items[i].answer).join(" · ")}`);
        }
        sd2(
          num(
            a.items.map((i) =>
              /_{2,}/.test(i.sentence) ? i.sentence.replace(/_{2,}/g, BLANK) : `${i.sentence} ${BLANK}`
            )
          )
        );
        kd.push(num(a.items.map((i) => i.answer)));
        break;
      }
      case "matching": {
        sd2(
          opts.leaderRead
            ? "_Draw a line from each one on the left to the one it goes with on the right._"
            : "_Write the letter of the matching item next to each number._"
        );
        const order = shuffledOrder(a.pairs.length, `${seed}:m${n}`);
        const rows = a.pairs.map(
          (p, i) => `| ${i + 1}. ${esc(p.left)} | ${letter(i)}. ${esc(a.pairs[order[i]].right)} |`
        );
        sd2(["| Match | With |", "| --- | --- |", ...rows].join("\n"));
        const where = (i: number): string => letter(order.indexOf(i));
        kd.push(a.pairs.map((p, i) => `${i + 1} → ${where(i)} (${p.right})`).join("\n\n"));
        break;
      }
      case "sequencing": {
        sd2(`_${a.prompt?.trim() || "Number these from first (1) to last."}_`);
        const order = shuffledOrder(a.items.length, `${seed}:s${n}`);
        sd2(order.map((i) => `- \\_\\_\\_ ${a.items[i]}`).join("\n"));
        kd.push(num(a.items));
        break;
      }
      case "true_false":
        sd2("_Write T or F. If it is false, rewrite it so it is true._");
        sd2(a.items.map((i, k) => `${k + 1}. ${i.statement}  \n   T / F &nbsp; Fix: ${LINE}`).join("\n"));
        kd.push(
          a.items
            .map(
              (i, k) =>
                `${k + 1}. ${i.answer ? "True" : "False"}${!i.answer && i.correction ? `. Fix: ${i.correction}` : ""}`
            )
            .join("\n")
        );
        break;
      case "scripture_lookup":
        sd2("_Look up each passage. Write what it says in your own words and how it connects._");
        sd2(a.items.map((i, k) => `${k + 1}. **${i.reference}**: ${i.prompt}`).join("\n"));
        kd.push(a.items.map((i, k) => `${k + 1}. ${i.reference}: ${i.answer ?? "(open response)"}`).join("\n"));
        break;
      case "compare_contrast": {
        sd2("_Fill in the table._");
        sd2(
          [
            `| | ${esc(a.subjectA)} | ${esc(a.subjectB)} |`,
            "| --- | --- | --- |",
            ...a.rows.map((r) => `| ${esc(r.aspect)} | &nbsp; | &nbsp; |`),
          ].join("\n")
        );
        kd.push(
          [
            `| | ${esc(a.subjectA)} | ${esc(a.subjectB)} |`,
            "| --- | --- | --- |",
            ...a.rows.map((r) => `| ${esc(r.aspect)} | ${esc(r.a ?? "")} | ${esc(r.b ?? "")} |`),
          ].join("\n")
        );
        break;
      }
      case "word_study":
        sd2(
          `**Word:** ${a.term}${a.original ? ` (${a.original})` : ""}${a.gloss ? `. ${a.gloss}` : ""}`
        );
        sd2(num(a.items.map((i) => i.prompt)));
        kd.push(num(a.items.map((i) => i.answer ?? "(open response)")));
        break;
      case "case_study":
        sd2(`> ${a.scenario.replace(/\n+/g, "\n> ")}`);
        sd2(num(a.items.map((i) => i.prompt)));
        kd.push(num(a.items.map((i) => i.answer ?? "(open response)")));
        break;
      case "discussion":
      case "application":
      case "reflection":
      case "prayer":
        if (a.type === "discussion") sd2("_Talk these over with your group, then write down one thing you heard._");
        if (a.type === "application") sd2("_Be specific. Write what you will actually do._");
        if (a.type === "prayer")
          sd2(opts.leaderRead ? "_Pray together. Let each child add a word or two._" : "_Pray, or write a short prayer of your own._");
        sd2(num(a.items.map((i) => i.prompt)));
        if (a.items.some((i) => i.answer))
          kd.push(num(a.items.map((i) => i.answer ?? "(open response)")));
        break;
      case "memory_verse":
        sd2(`**${a.reference}**${a.text ? `\n\n> ${a.text}` : ""}`);
        sd2(a.task);
        kd.push(`${a.reference}${a.text ? `: ${a.text}` : ""}`);
        break;
      case "essay":
        sd2(a.prompt);
        if (opts.essayWords) sd2(`Aim for about ${opts.essayWords} words.`);
        if (a.points?.length) sd2(`A strong answer will:\n${a.points.map((p) => `- ${p}`).join("\n")}`);
        break;
      case "draw_and_tell":
        sd2(`**Draw:** ${a.drawPrompt}\n\n&nbsp;\n\n&nbsp;\n\n**Tell:** ${a.tellPrompt}`);
        if (a.leaderNote) kd.push(a.leaderNote);
        break;
      case "word_scramble": {
        sd2("_Unscramble each word._");
        sd2(
          a.items
            .map((i, k) => `${k + 1}. **${scrambleWord(i.word, `${seed}:w${n}:${k}`)}** (${i.hint}) ${BLANK}`)
            .join("\n")
        );
        kd.push(num(a.items.map((i) => i.word.toUpperCase())));
        break;
      }
      case "circle_answer":
        sd2("_Circle the right answer._");
        sd2(
          a.items
            .map((i, k) => `${k + 1}. ${i.prompt}  \n   ${i.choices.map((c, j) => `(${letter(j)}) ${c}`).join(" &nbsp; ")}`)
            .join("\n")
        );
        kd.push(a.items.map((i, k) => `${k + 1}. (${letter(i.answerIndex)}) ${i.choices[i.answerIndex]}`).join("\n"));
        break;
      case "take_home":
        sd2(`**For the parent or leader:** ${a.forParent}`);
        sd2(`**Talk about it:**\n${a.conversation.map((c) => `- ${c}`).join("\n")}`);
        sd2(`**Try this at home:** ${a.activity}`);
        if (a.prayer) sd2(`**Pray together:** ${a.prayer}`);
        break;
    }
    stu.push(sd.join("\n\n"));
    if (kd.length) key.push(`## ${n + 1}. ${a.title?.trim() || LABELS[a.type]}\n\n${kd.join("\n\n")}`);
  });

  stu.push(
    opts.leaderRead
      ? "_Parents and leaders: you can print this page, or type short notes in the submission box._"
      : "_Type your answers in the submission box, numbering each response. You can also print this page and write on it._"
  );
  return { studentMd: stu.join("\n\n"), keyMd: key.join("\n\n") };
}
