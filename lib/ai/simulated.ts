// Authoring-v2 · Phase 3 · Simulated AI provider (P3.1)
// ---------------------------------------------------------------------------
// Deterministic, offline stand-in for the real AiProvider (GATE B). Same input
// → same output, always: no randomness, no Date, no network. It is not a dumb
// stub — each method runs honest heuristics so the whole ingestion review flow
// (P3.3/P3.4/P3.6) can be built and demoed with realistic shapes before the
// real model is wired. The "this is simulated" fact is carried by the
// `simulated` flag from getProvider(); nothing this file emits mentions it.
//
// Reuse, not reinvention: quiz extraction wraps the tested paste parser
// (lib/quiz-paste-parser.ts) — that IS this job. Quizlets are emitted as the
// editor's own `Quizlet` block payload (lib/editor/blocks.ts).

import type { Block, Quizlet } from "../editor/blocks.ts";
import { serialize } from "../editor/serialize.ts";
import { parseQuizText, canInclude } from "../quiz-paste-parser.ts";
import { PAGE_MARKER } from "./preprocess.ts";
import type { Worksheet } from "../curriculum/worksheet.ts";
import type {
  AiProvider,
  Classification,
  ClassifyInput,
  CondensedChunk,
  DesignedChunk,
  ExtractedQuiz,
  GeneratedQuizlets,
  StructuredSyllabus,
  SyllabusLesson,
} from "./provider.ts";

// --- small pure helpers -----------------------------------------------------

/** Strip the markdown syntax a heuristic shouldn't show to a teacher. */
function plain(s: string): string {
  return s
    .replace(/`+/g, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s*/, "")
    .replace(/^>\s*/, "")
    .trim();
}

/** Code-point ordering — deterministic across locales (unlike localeCompare). */
function byCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Paragraph text only — drop heading, list, and directive lines so sentence
 *  splitting doesn't glue a heading onto the following sentence. */
function prose(md: string): string {
  return md
    .split("\n")
    .filter((l) => !/^\s*#{1,6}\s/.test(l))
    .filter((l) => !/^\s*[-*+]\s/.test(l))
    .filter((l) => !/^\s*\d+[.)]\s/.test(l))
    .filter((l) => !/^\s*:::/.test(l))
    .join(" ");
}

/** Split prose into sentences (best-effort, deterministic). */
function sentences(md: string): string[] {
  return plain(prose(md).replace(/\s+/g, " "))
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Distinct `**bold**` terms, first-seen order, sane length. */
function boldTerms(md: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of md.matchAll(/\*\*(.+?)\*\*/g)) {
    const t = m[1].trim();
    const key = t.toLowerCase();
    if (t.length >= 2 && t.length <= 48 && !seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  }
  return out;
}

/** Markdown heading texts (`#`..`######`), first-seen order. */
function headings(md: string): string[] {
  const out: string[] = [];
  for (const line of md.split("\n")) {
    const m = line.match(/^#{1,6}\s+(.+)$/);
    if (m) out.push(m[1].trim());
  }
  return out;
}

// --- classification ---------------------------------------------------------

const OPTION_LIKE = /^\*?\s*[a-fA-F][.)]\s+\S/;
const WEEK_LINE = /^(week|lesson|unit|module|session|class|day)\s*#?\s*\d+/i;

function classify(input: ClassifyInput): Classification {
  const name = (input.filename ?? "").toLowerCase();
  const mime = (input.mimeType ?? "").toLowerCase();
  const text = input.text ?? "";
  const lines = text.split("\n").map((l) => l.trim());

  // 1. Filename is the strongest signal a teacher gives us — trust it (high).
  if (/syllabus|course\s*outline|course\s*schedule/.test(name)) {
    return { kind: "syllabus", confidence: "high", rationale: `Filename "${input.filename}" indicates a syllabus or course schedule.` };
  }
  if (/\b(quiz|test|exam|assessment|midterm|final)\b/.test(name)) {
    return { kind: "quiz", confidence: "high", rationale: `Filename "${input.filename}" indicates a quiz or test.` };
  }
  if (/\b(reading|chapter|excerpt|article|reader|handout)\b/.test(name)) {
    return { kind: "reading", confidence: "high", rationale: `Filename "${input.filename}" indicates a reading or article.` };
  }
  if (/\b(lesson|teaching|lecture|plan|notes)\b/.test(name)) {
    return { kind: "lesson", confidence: "high", rationale: `Filename "${input.filename}" indicates lesson or teaching material.` };
  }

  // 2. Content structure.
  const weekLines = lines.filter((l) => WEEK_LINE.test(l)).length;
  const quizzable = parseQuizText(text).filter(canInclude).length;
  const optionLines = lines.filter((l) => OPTION_LIKE.test(l)).length;
  const words = text.split(/\s+/).filter(Boolean).length;
  const docLike = /pdf|msword|officedocument|wordprocessingml|epub/.test(mime);

  if (quizzable >= 1) {
    return { kind: "quiz", confidence: quizzable >= 2 ? "high" : "low", rationale: `${quizzable} question${quizzable === 1 ? "" : "s"} with answer choices and a marked correct answer ${quizzable === 1 ? "was" : "were"} detected.` };
  }
  if (weekLines >= 2) {
    return { kind: "syllabus", confidence: weekLines >= 3 ? "high" : "low", rationale: `${weekLines} week/lesson-numbered schedule lines were detected.` };
  }
  if (optionLines >= 2) {
    return { kind: "quiz", confidence: "low", rationale: `Answer-choice lines (a), b), c)…) were detected without a clearly parseable question.` };
  }
  if (words >= 120 && weekLines === 0) {
    return { kind: "reading", confidence: words >= 250 ? "high" : "low", rationale: `${words} words of continuous prose with no schedule or quiz structure${docLike ? "; document-style file" : ""}.` };
  }
  if (docLike && words >= 40) {
    return { kind: "reading", confidence: "low", rationale: `Document-style file (${mime}) with prose content and no schedule or quiz structure.` };
  }

  // 3. Nothing distinctive — teaching material is the safe default.
  return { kind: "lesson", confidence: "low", rationale: `No syllabus schedule, quiz structure, or long-form reading was detected; treating it as lesson material.` };
}

// --- syllabus structuring ---------------------------------------------------

// Grouping headers (Unit/Module/Part/Section N: Title) vs lesson rows
// (Week/Lesson/Session N: Title, or a plain numbered "1. Title"). Both require
// explicit structure (a number + delimiter) so plain prose lines don't misfire.
const SECTION_LINE = /^(unit|module|part|section)\s+[\divxlcdm]+\s*[:.)\-–—]\s*(.+)$/i;
const LESSON_LINE = /^(week|lesson|session|class|day)\s*#?\s*\d+\s*[:.)\-–—]\s*(.+)$/i;
const NUMBERED_LINE = /^\d+\s*[.)]\s+(.+)$/;

function structureSyllabus(text: string): StructuredSyllabus {
  const lessons: SyllabusLesson[] = [];
  let section: string | undefined;

  const push = (title: string) => {
    const t = plain(title).replace(/\s{2,}/g, " ").trim();
    if (!t) return;
    lessons.push(section ? { title: t, sectionTitle: section } : { title: t });
  };

  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;

    const lesson = line.match(LESSON_LINE);
    if (lesson) {
      push(lesson[2]);
      continue;
    }
    const sec = line.match(SECTION_LINE);
    if (sec) {
      section = plain(sec[2]).trim() || undefined;
      continue;
    }
    const num = line.match(NUMBERED_LINE);
    if (num) push(num[1]);
  }

  return { lessons };
}

// --- quiz extraction (wrap the paste parser) --------------------------------

const QUESTIONISH = /^(?:\d+[.)]|Q\d+[:.)]|\*?\s*[a-fA-F][.)])/i;

function extractQuiz(text: string): ExtractedQuiz {
  const lines = text.split("\n");
  const firstIdx = lines.findIndex((l) => l.trim());
  const first = firstIdx >= 0 ? lines[firstIdx].trim() : "";

  let title = "Imported quiz";
  let body = text;

  const isHeading = /^#{1,6}\s+/.test(first);
  const isQuizLabel = /^(quiz|test|exam|assessment|midterm|final)\b/i.test(first);
  if (first && (isHeading || isQuizLabel) && !QUESTIONISH.test(first)) {
    const cleaned = plain(first).replace(/[:\s]+$/, "").trim();
    if (cleaned) title = cleaned;
    // Drop the title line so it isn't parsed as a junk question.
    body = [...lines.slice(0, firstIdx), ...lines.slice(firstIdx + 1)].join("\n");
  }

  // parseQuizText output IS the ExtractedQuestion shape (ParsedQuestion).
  return { title, questions: parseQuizText(body) };
}

// --- quizlet generation -----------------------------------------------------

// Generic, off-topic distractors for a seminary reading — deterministically
// filtered against the source so a real term never becomes a wrong answer.
const DISTRACTORS = [
  "church budgeting and finance",
  "building maintenance schedules",
  "social-media marketing plans",
  "weekly event logistics",
  "parking and facilities planning",
];
const FALLBACK_DISTRACTORS = ["a topic not covered here", "none of the above"];

function sentenceContaining(text: string, term: string): string | undefined {
  const needle = term.toLowerCase();
  return sentences(text).find((s) => s.toLowerCase().includes(needle));
}

function recognitionQuizlet(readingMd: string, correct: string, offset: number): Quizlet {
  const lower = readingMd.toLowerCase();
  const pool = DISTRACTORS.filter(
    (d) => !lower.includes(d.toLowerCase()) && d.toLowerCase() !== correct.toLowerCase(),
  );
  let picks = pool.slice(offset, offset + 2);
  if (picks.length < 2) picks = pool.slice(0, 2);
  for (const f of FALLBACK_DISTRACTORS) {
    if (picks.length >= 2) break;
    if (!picks.includes(f)) picks.push(f);
  }
  const options = [correct, ...picks.slice(0, 2)].sort(byCodePoint);
  const explain = sentenceContaining(readingMd, correct);
  return {
    prompt: "Which of these topics does this reading focus on?",
    options,
    correct: options.indexOf(correct),
    ...(explain ? { explain } : {}),
  };
}

function generateQuizlets(readingMd: string): GeneratedQuizlets {
  const terms = boldTerms(readingMd);
  const heads = headings(readingMd);
  const keys: string[] = [];
  for (const k of [...terms, ...heads]) {
    if (!keys.some((x) => x.toLowerCase() === k.toLowerCase())) keys.push(k);
  }
  const firstSentence = sentences(readingMd)[0];

  const quizlets: Quizlet[] = [];

  // 1. Recognition MCQ on the first key term/heading.
  if (keys[0]) quizlets.push(recognitionQuizlet(readingMd, keys[0], 0));

  // 2. True/False comprehension on the opening claim (honestly from the text).
  if (firstSentence && firstSentence.length >= 12) {
    const claim = firstSentence.length > 160 ? firstSentence.slice(0, 157).trim() + "…" : firstSentence;
    quizlets.push({
      prompt: `True or false: the reading states — "${claim}"`,
      options: ["True", "False"],
      correct: 0,
      explain: "This is stated directly in the opening of the reading.",
    });
  }

  // 3. Recognition MCQ on a second distinct key term/heading.
  if (keys[1]) quizlets.push(recognitionQuizlet(readingMd, keys[1], 1));

  return { quizlets: quizlets.slice(0, 3) };
}

// --- design pass (structure, don't invent) ----------------------------------

// Recurring workbook labels → callout variants. Only these lift; anything else
// stays plain text (an unknown label is content, not structure).
const SECTION_VARIANTS: Record<string, string> = {
  read: "scripture",
  "memory verse": "scripture",
  scripture: "scripture",
  pray: "prayer",
  prayer: "prayer",
  do: "activity",
  activity: "activity",
  think: "note",
  apply: "note",
  discuss: "note",
  remember: "note",
};

const DAYISH = /^(day|week|lesson|session|unit|part)\s+\d+\b.{0,40}$/i;
const SECTION_LABEL = /^([A-Za-z][A-Za-z ]{1,20}):\s*(.*)$/;
const BLANK_RUN = /(?:_+\s*){3,}/;

/** Strip emphasis/heading wrappers for structure tests (mirrors preprocess). */
function bare(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[*_]{1,3}/, "")
    .replace(/[*_]{1,3}\s*$/, "")
    .trim();
}

/** Letter-soup detector: mostly single-character tokens (a decoder table or
 *  scrambled puzzle after text extraction). */
function charSoup(line: string): boolean {
  const toks = line.trim().split(/\s+/).filter(Boolean);
  if (toks.length < 4) return false;
  return toks.filter((t) => t.length === 1).length / toks.length >= 0.7;
}

/** Shouty label line ("FOOD FOR GROWTH") — a designed sub-heading. */
function shouty(b: string): boolean {
  return (
    b.length >= 4 &&
    b.length <= 60 &&
    /^[A-Z0-9 ,&'!?"“”.-]+$/.test(b) &&
    /[A-Z]{2}/.test(b)
  );
}

/** Any line that starts a NEW structure — a callout body must stop here. */
function structuralLine(raw: string): boolean {
  const t = raw.trim();
  if (!t || PAGE_MARKER.test(t)) return true;
  const b = bare(t);
  if (DAYISH.test(b) || shouty(b)) return true;
  if (BLANK_RUN.test(t) || charSoup(t) || OPTION_LIKE.test(t)) return true;
  const label = b.match(SECTION_LABEL);
  return Boolean(label && SECTION_VARIANTS[label[1].trim().toLowerCase()]);
}

/** Serialize questions in the quizlet DSL exactly as lib/editor/serialize.ts
 *  does (flattened whitespace, `\*`-escaped leading stars, `* ` marker). */
function quizletDirective(
  qs: { prompt: string; options: string[]; correctIndex: number }[]
): string {
  const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
  const body = qs
    .map((q) => {
      const opts = q.options
        .map(
          (o, i) =>
            `- ${i === q.correctIndex ? "* " : ""}${flat(o).replace(/^\*/, "\\*")}`
        )
        .join("\n");
      return `Q: ${flat(q.prompt)}\n${opts}`;
    })
    .join("\n\n");
  return `:::quizlet\n${body}\n:::`;
}

/**
 * Deterministic design pass over ONE chunk: DAY/WEEK lines → `##`, shouty
 * label lines → `###`, known recurring labels (READ/PRAY/DO/…) → variant
 * callouts, answer-marked question clusters → quizlet blocks (via the tested
 * paste parser — unmarked questions stay text), extraction-mangled runs
 * (fill-in blanks, letter soup) → a "Printed activity" placeholder callout
 * naming the nearest page marker. Everything else passes through unchanged —
 * structure, don't invent.
 */
function designLesson(chunk: string): DesignedChunk {
  const lines = chunk.split("\n");
  const out: string[] = [];
  let page: number | undefined;
  let i = 0;

  const pushBlock = (s: string): void => {
    if (out.length && out[out.length - 1] !== "") out.push("");
    out.push(s, "");
  };
  const placeholder = (): void =>
    pushBlock(
      `:::callout{type=activity}\nPrinted activity — see${
        page ? ` page ${page} of` : ""
      } the original document.\n:::`
    );

  while (i < lines.length) {
    const raw = lines[i];
    const t = raw.trim();
    const pm = t.match(PAGE_MARKER);
    if (pm) {
      page = Number(pm[1]);
      i++;
      continue;
    }
    const b = bare(t);

    // Mangled visual activities → placeholder (swallow the contiguous run).
    if (t && (BLANK_RUN.test(t) || charSoup(t))) {
      while (i < lines.length && (BLANK_RUN.test(lines[i]) || charSoup(lines[i]))) i++;
      placeholder();
      continue;
    }

    // DAY 5 / Week 3 … → section heading.
    if (DAYISH.test(b)) {
      pushBlock(`## ${b}`);
      i++;
      continue;
    }

    // Known recurring label → callout (body = rest of line + following lines
    // until a blank line or the next structural line).
    const label = b.match(SECTION_LABEL);
    const variant = label && SECTION_VARIANTS[label[1].trim().toLowerCase()];
    if (label && variant) {
      const body: string[] = label[2] ? [label[2]] : [];
      i++;
      // Continuation = plain prose only; ANY new structure ends the callout.
      while (i < lines.length && !structuralLine(lines[i])) {
        // A prose line directly followed by option lines is a quiz prompt —
        // leave it for the quizlet lifter.
        if (i + 1 < lines.length && OPTION_LIKE.test(lines[i + 1].trim())) break;
        body.push(lines[i].trim());
        i++;
      }
      const md = body.join(" ").replace(/\s+/g, " ").trim();
      if (md) pushBlock(`:::callout{type=${variant}}\n${md}\n:::`);
      continue;
    }

    // Answer-marked question cluster → quizlet (paste parser is the judge).
    if (t && i + 1 < lines.length && OPTION_LIKE.test(lines[i + 1].trim())) {
      let j = i + 1;
      while (
        j < lines.length &&
        (OPTION_LIKE.test(lines[j].trim()) ||
          /^answer\s*[:\-]/i.test(lines[j].trim()))
      )
        j++;
      const qs = parseQuizText(lines.slice(i, j).join("\n")).filter(
        (q) => q.confidence === "high" && canInclude(q)
      );
      if (qs.length > 0) {
        pushBlock(quizletDirective(qs));
        i = j;
        continue;
      }
    }

    // Shouty short line → sub-heading.
    if (shouty(b)) {
      pushBlock(`### ${b}`);
      i++;
      continue;
    }

    out.push(raw);
    i++;
  }

  const markdown = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { markdown: markdown || chunk.trim() };
}

// --- managed-content chat editing (ADR-016) ---------------------------------

import type {
  SlotChangeProposal,
  SlotChangeProposalInput,
} from "./model-tasks.ts";

/**
 * Deterministic slot-change proposals. Understands one honest grammar:
 *   change "<current text fragment>" to "<replacement>"
 * (also: replace/set … to/with …). The fragment is matched case-insensitively
 * against each slot's CURRENT text; the whole fragment is substituted in
 * place, preserving the rest of the slot. Anything else returns no changes
 * plus a reply teaching the grammar — same input, same output, always.
 */
function proposeSlotChanges(
  input: SlotChangeProposalInput
): SlotChangeProposal {
  const m = input.message.match(
    /(?:change|replace|set)\s+["“]([^"”]+)["”]\s+(?:to|with)\s+["“]([^"”]+)["”]/i
  );
  if (!m) {
    return {
      reply:
        'Simulated AI understands: change "<current text>" to "<new text>". Quote both parts exactly.',
      changes: [],
    };
  }
  const [, from, to] = m;
  const needle = from.toLowerCase();
  const changes = input.slots
    .filter((s) => s.current.toLowerCase().includes(needle))
    .map((s) => {
      const at = s.current.toLowerCase().indexOf(needle);
      return {
        slotId: s.id,
        value:
          s.current.slice(0, at) + to + s.current.slice(at + from.length),
      };
    });
  return changes.length === 0
    ? {
        reply: `No editable text on this page contains "${from}".`,
        changes: [],
      }
    : {
        reply: `Replaced "${from}" with "${to}" in ${changes.length} place${changes.length === 1 ? "" : "s"}.`,
        changes,
      };
}

// --- provider ---------------------------------------------------------------

function simulatedGraded(text: string): ExtractedQuiz {
  const ss = sentences(text).filter((s) => s.length > 40);
  const questions = ss.slice(0, 3).map((s) => ({
    prompt: `True or false: the source argues that ${plain(s).slice(0, 120).replace(/[.!?]+$/, "")}.`,
    kind: "true_false" as const,
    options: ["True", "False"],
    correctIndex: 0,
    confidence: "high" as const,
    reasons: [] as string[],
  }));
  return { title: "Questions from reading", questions };
}

function simulatedWorksheet(): Worksheet {
  return {
    title: "Reading worksheet",
    intro: "Complete this worksheet after reading the assigned source.",
    activities: [
      {
        type: "short_answer",
        items: [{ prompt: "State the main claim of the reading in your own words.", answer: "(simulated)" }],
      },
      { type: "discussion", items: [{ prompt: "What in the reading challenged you most, and why?" }] },
      { type: "application", items: [{ prompt: "Describe one way you will apply this." }] },
    ],
  };
}

/** Scripture references as spoken/captioned: "genesis 1:26-27", "1 peter 2:2". */
const SCRIPTURE_REF =
  /\b(?:[1-3]\s)?(?:genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|titus|philemon|hebrews|james|peter|jude|revelation)\s\d{1,3}:\d{1,3}(?:-\d{1,3})?/gi;

const titleCase = (s: string): string => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());

/**
 * Deterministic study-notes stand-in for the condense pass: the first sentence
 * of each paragraph (capped), plus one callout listing every scripture
 * reference found. Summarizes by selection only — never writes new content.
 * A chunk with no sentences returns empty markdown (client skips it).
 */
function condenseChunk(chunk: string): CondensedChunk {
  const paragraphs = chunk
    .split(/\n\s*\n/)
    .map((p) => plain(p).replace(/\s+/g, " "))
    .filter(Boolean);
  const bullets: string[] = [];
  for (const p of paragraphs) {
    const first = p.split(/(?<=[.!?])\s+/)[0]?.trim() ?? "";
    if (first.length < 20) continue;
    const sentence = first.charAt(0).toUpperCase() + first.slice(1);
    bullets.push(/[.!?]$/.test(sentence) ? sentence : `${sentence}.`);
    if (bullets.length >= 6) break;
  }
  const refs = [...new Set((chunk.match(SCRIPTURE_REF) ?? []).map((r) => titleCase(r.toLowerCase())))];
  const blocks: Block[] = [];
  if (bullets.length) blocks.push({ type: "ul", items: bullets });
  if (refs.length)
    blocks.push({ type: "callout", variant: "scripture", md: `Scripture: ${refs.join("; ")}` });
  return { markdown: blocks.length ? serialize(blocks).trim() : "" };
}

export class SimulatedProvider implements AiProvider {
  async generateGradedQuestions(text: string, _preset?: unknown): Promise<ExtractedQuiz> {
    void _preset;
    return simulatedGraded(text);
  }
  async generateWorksheet(_text: string, _preset?: unknown): Promise<Worksheet> {
    void _text;
    void _preset;
    return simulatedWorksheet();
  }
  async classifyDocument(input: ClassifyInput): Promise<Classification> {
    return classify(input);
  }
  async structureSyllabus(text: string): Promise<StructuredSyllabus> {
    return structureSyllabus(text);
  }
  async extractQuizFromText(text: string): Promise<ExtractedQuiz> {
    return extractQuiz(text);
  }
  async generateQuizlets(readingMd: string, _preset?: unknown): Promise<GeneratedQuizlets> {
    void _preset;
    return generateQuizlets(readingMd);
  }
  async condenseChunk(chunk: string, _preset?: unknown): Promise<CondensedChunk> {
    void _preset;
    return condenseChunk(chunk);
  }
  async designLesson(chunk: string): Promise<DesignedChunk> {
    return designLesson(chunk);
  }
  async proposeSlotChanges(
    input: SlotChangeProposalInput
  ): Promise<SlotChangeProposal> {
    return proposeSlotChanges(input);
  }
}
