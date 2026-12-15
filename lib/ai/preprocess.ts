/**
 * Deterministic local preprocessing for AI provider calls (product decision, 2026-07-19:
 * "there's a lot we can pre-process before sending — really what Anthropic is
 * going to do is just read it and give us form and classification").
 *
 * Each helper shrinks what a provider sends to the model to just the signal
 * that task needs. Pure functions — no network, no randomness — shared by the
 * CLI provider today and the API provider later (same token-spend win), and
 * exercised directly by the e2e suite.
 */

import { MODEL_INPUT_CHARS } from "./limits.ts";

const WEEK_LINE = /^\s*(?:week|lesson|session|day|unit|module|part|section)\s*\d+/i;
const NUMBERED_LINE = /^\s*\d+[.)]\s+\S/;
const OPTION_LINE = /^\s*\*?\s*[a-fA-F][.)]\s+\S/;
const ANSWER_LINE = /^\s*answer\s*[:-]/i;
const HEADING_LINE = /^\s*#{1,6}\s+\S|^\s*[A-Z][A-Za-z0-9 ,&'-]{2,60}:?\s*$/;

/**
 * docx/web ingestion emits MARKDOWN, so structural lines arrive wrapped in
 * emphasis ("**Week 1 – …**") that defeats the line regexes above (live
 * failure: Hermeneutics syllabus 2026-07-19 — 0 of 8 week headers detected,
 * skeleton fell back to raw text). Strip emphasis wrappers and heading marks
 * for structure testing; the bare line is also what skeleton consumers get.
 */
function bareLine(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[*_]{1,3}/, "")
    .replace(/[*_]{1,3}\s*$/, "")
    .trim();
}

/** Cheap structural features, computed locally — the classifier's real signal. */
export function documentFeatures(text: string): {
  lines: number;
  words: number;
  weekLines: number;
  numberedLines: number;
  optionLines: number;
  answerLines: number;
  headingLines: number;
} {
  const lines = text.split("\n");
  let weekLines = 0, numberedLines = 0, optionLines = 0, answerLines = 0, headingLines = 0;
  for (const raw of lines) {
    const l = bareLine(raw);
    if (WEEK_LINE.test(l)) weekLines++;
    if (NUMBERED_LINE.test(l)) numberedLines++;
    if (OPTION_LINE.test(raw)) optionLines++;
    if (ANSWER_LINE.test(l)) answerLines++;
    if (HEADING_LINE.test(l)) headingLines++;
  }
  return {
    lines: lines.length,
    words: text.split(/\s+/).filter(Boolean).length,
    weekLines,
    numberedLines,
    optionLines,
    answerLines,
    headingLines,
  };
}

/**
 * Classification digest: structural feature summary + a head sample + a small
 * tail sample. ~3KB instead of the whole document — classification needs the
 * shape and the opening, not every paragraph.
 */
export function classificationDigest(text: string): string {
  const f = documentFeatures(text);
  const head = text.slice(0, 3000).trim();
  const mid =
    text.length > 8000
      ? text.slice(Math.floor(text.length / 2), Math.floor(text.length / 2) + 700).trim()
      : "";
  const tail = text.length > 4200 ? text.slice(-600).trim() : "";
  return [
    `STRUCTURAL FEATURES (computed locally over the FULL document): ${f.lines} lines, ${f.words} words, ` +
      `${f.weekLines} week/unit-numbered lines, ${f.numberedLines} numbered-item lines, ` +
      `${f.optionLines} a)-style option lines, ${f.answerLines} "Answer:" lines, ${f.headingLines} heading-like lines.`,
    "",
    "DOCUMENT OPENING:",
    head,
    ...(mid ? ["", "DOCUMENT MIDDLE (sample):", mid] : []),
    ...(tail ? ["", "DOCUMENT ENDING:", tail] : []),
  ].join("\n");
}

/**
 * Syllabus skeleton: only the structural lines (weeks/units/numbered items/
 * headings) with their line order preserved — the prose between them is not
 * needed to extract a lesson list. Falls back to a capped slice of the full
 * text when the document has too little detected structure to be safe.
 */
export function syllabusSkeleton(text: string): string {
  const lines = text.split("\n");
  const kept: string[] = [];
  for (const l of lines) {
    const t = bareLine(l);
    if (!t) continue;
    if (WEEK_LINE.test(t) || NUMBERED_LINE.test(t) || HEADING_LINE.test(t)) {
      kept.push(t.slice(0, 300));
    }
  }
  if (kept.length < 3) return text.slice(0, 12_000);
  return kept.join("\n").slice(0, 8_000);
}

/**
 * Question regions: contiguous line-blocks that look question-shaped
 * (numbered prompts, option lines, Answer lines) plus one line of context on
 * each side. Everything else (cover pages, instructions, essays) stays home.
 * Falls back to a capped slice when nothing question-shaped is detected.
 */
export function questionRegions(text: string): string {
  const lines = text.split("\n");
  const keep = new Array<boolean>(lines.length).fill(false);
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (NUMBERED_LINE.test(t) || OPTION_LINE.test(t) || ANSWER_LINE.test(t) || /\(true\s*\/\s*false\)/i.test(t)) {
      keep[i] = true;
      if (i > 0) keep[i - 1] = true;
      if (i + 1 < lines.length) keep[i + 1] = true;
    }
  }
  const regions: string[] = [];
  let current: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (keep[i]) {
      current.push(lines[i]);
    } else if (current.length) {
      regions.push(current.join("\n"));
      current = [];
    }
  }
  if (current.length) regions.push(current.join("\n"));
  if (regions.length === 0) return text.slice(0, 20_000);
  return regions.join("\n\n---\n\n").slice(0, 20_000);
}

/**
 * Post-guard for structureSyllabus outputs: models given a
 * weeks-with-repeated-sessions syllabus ("Week N" headers, "Session One:" /
 * "Session Two:" under each) tend to return the generic session labels as the
 * lesson titles with the real week line relegated to sectionTitle. Accept-side
 * dedupe by title then collapses the list to a few stray lines (live failure:
 * Hermeneutics syllabus 2026-07-19 → 3 junk stubs instead of 8 weeks). When
 * the shape says that happened — duplicate titles dominate and the section
 * titles are distinct — the section titles ARE the lesson list: one lesson per
 * section, source order preserved. Unique-title outlines pass through intact.
 */
export function collapseRepeatedSubdivisions(
  lessons: { title: string; sectionTitle?: string }[]
): { title: string; sectionTitle?: string }[] {
  if (lessons.length < 4) return lessons;
  const counts = new Map<string, number>();
  for (const l of lessons) {
    const key = l.title.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const duplicateRows = lessons.filter(
    (l) => (counts.get(l.title.trim().toLowerCase()) ?? 0) > 1
  );
  const sections: string[] = [];
  const seen = new Set<string>();
  for (const l of lessons) {
    const s = l.sectionTitle?.trim();
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    sections.push(s);
  }
  if (duplicateRows.length < lessons.length / 2 || sections.length < 2) {
    return lessons;
  }
  return sections.map((title) => ({ title }));
}

/** Page marker emitted by the PDF extractor ("-- 12 of 52 --"). The design
 *  pass uses these for chunk boundaries and "see page N" placeholders. */
export const PAGE_MARKER = /^\s*--\s*(\d+)\s+of\s+\d+\s*--\s*$/;

/** A line that starts a designed section: a heading, a week/day/unit line, or
 *  a shouty label line ("MEMORY VERSE", "FOOD FOR GROWTH"). */
function sectionStart(line: string): boolean {
  const t = bareLine(line);
  if (!t) return false;
  return (
    WEEK_LINE.test(t) ||
    /^#{1,3}\s+\S/.test(line.trim()) ||
    (/^[A-Z][A-Z0-9 ,&'!?-]{3,60}$/.test(t) && !/[a-z]/.test(t))
  );
}

/**
 * Split a document into design-pass chunks (≤~targetChars each), breaking at
 * structural boundaries — page markers and section starts — so a chunk never
 * opens mid-thought. One model call per chunk keeps a single serverless
 * invocation's output small enough for the lanes' max_tokens and duration
 * budget regardless of document length (same posture as per-item classify).
 * Pure and deterministic; e2e-exercised.
 */
// 5k target: a live 7.2k chunk took ~133s of model time (thinking + ~8k chars
// out, 2026-07-20) — smaller chunks keep each serverless call well inside the
// import surface's maxDuration with headroom.
/**
 * Split an oversized segment at the best boundary before the budget: a blank
 * line (paragraph), else a line end, else a sentence end, else a space — never
 * mid-word. The old fixed-offset slice cut "willing" in half and the design
 * pass then dropped the front of a block quote (Piper trial, 2026-12-10).
 * Every character lands in exactly one chunk.
 */
export function splitAtBoundaries(seg: string, targetChars: number): string[] {
  const out: string[] = [];
  let rest = seg;
  while (rest.length > targetChars) {
    const window = rest.slice(0, targetChars);
    const floor = Math.floor(targetChars * 0.4);
    let cut = -1;
    for (const re of [/\n\s*\n/g, /\n/g, /[.!?]["”’)]*\s/g, /\s/g]) {
      let last = -1;
      let end = -1;
      for (const m of window.matchAll(re)) {
        last = m.index ?? -1;
        end = last + m[0].length;
      }
      if (last >= floor) {
        cut = end;
        break;
      }
    }
    if (cut <= 0) cut = targetChars;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.trim()) out.push(rest);
  return out;
}

export function designChunks(text: string, targetChars = 5_000): string[] {
  const lines = text.split("\n");
  // Segment at page markers / section starts (segment includes its opener).
  const segments: string[] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (current.length > 0 && (PAGE_MARKER.test(line) || sectionStart(line))) {
      segments.push(current.join("\n"));
      current = [];
    }
    current.push(line);
  }
  if (current.length) segments.push(current.join("\n"));

  // Greedily pack segments; hard-split any single segment over budget.
  const chunks: string[] = [];
  let buf = "";
  const flush = (): void => {
    if (buf.trim()) chunks.push(buf);
    buf = "";
  };
  for (const seg of segments) {
    if (seg.length > targetChars) {
      flush();
      chunks.push(...splitAtBoundaries(seg, targetChars));
      continue;
    }
    if (buf.length + seg.length + 1 > targetChars) flush();
    buf = buf ? `${buf}\n${seg}` : seg;
  }
  flush();
  return chunks.length ? chunks : [text];
}

/**
 * Quizlet source trim: headings + the first sentences of each paragraph,
 * capped — enough substance to write 1-3 comprehension checks without
 * shipping the whole reading.
 */
export function trimForQuizlets(text: string): string {
  // Chapter-length readings go in whole: the old 8k trim kept two sentences per
  // paragraph, which is why drafted questions were illustration trivia instead
  // of the chapter's argument (Piper trial, 2026-12-10).
  if (text.length <= MODEL_INPUT_CHARS) return text;
  const paragraphs = text.split(/\n\s*\n/);
  const kept: string[] = [];
  let budget = 45_000;
  for (const p of paragraphs) {
    const t = p.trim();
    if (!t) continue;
    const piece = HEADING_LINE.test(t.split("\n")[0])
      ? t.slice(0, 400)
      : t.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ").slice(0, 400);
    if (piece.length + 2 > budget) break;
    kept.push(piece);
    budget -= piece.length + 2;
  }
  return kept.join("\n\n").slice(0, 45_000);
}
