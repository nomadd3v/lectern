// AI provider interface
// ---------------------------------------------------------------------------
// The single typed seam every AI-shaped ingestion feature calls (ADR-007,
// design notes). Consumers (the Import tab, the accept lanes, the AI-assist
// surfaces) call `getProvider()` and use `.provider` for the work and
// `.simulated` to drive the "Simulated" UI badge. They never construct a
// provider directly, so the badge and the behaviour can never disagree.
//
// Until an Anthropic key is configured, `getProvider()`
// hands back the deterministic `SimulatedProvider`. When the key is present the
// same interface is served by `AnthropicProvider` (lib/ai/anthropic.ts, gated —
// throws until built). Swapping providers is zero call-site change: the
// contract below is the whole surface.
//
// Provider outputs deliberately speak the shapes the rest of the app already
// uses: quiz questions are `ParsedQuestion` (identical to the paste-parser
// output and to `addQuestionsBatch` input, plus its `reasons` for the review
// UI); generated quizlets are the editor's own `Quizlet` block payload.

import type { Quizlet } from "../editor/blocks.ts";
import type { ParsedQuestion } from "../quiz-paste-parser.ts";
import { SimulatedProvider } from "./simulated.ts";
import { AnthropicProvider } from "./anthropic.ts";
import { ClaudeCliProvider } from "./claude-cli.ts";
import type { Worksheet } from "../curriculum/worksheet.ts";
import type { CurriculumPreset } from "../curriculum/presets/types.ts";

export type { Worksheet } from "../curriculum/worksheet.ts";

/** What an ingested document is, for routing to an accept lane (ADR-007). */
export type DocumentKind = "lesson" | "syllabus" | "quiz" | "reading";

/** How sure a heuristic/model is — drives the low-confidence review flag. */
export type Confidence = "high" | "low";

/** Everything the classifier gets to look at for one document. */
export type ClassifyInput = {
  filename?: string;
  mimeType?: string;
  text: string;
};

export type Classification = {
  kind: DocumentKind;
  confidence: Confidence;
  /** Human-readable why — shown in the review queue. Never mentions the provider. */
  rationale: string;
  /** Best-effort bibliographic hints from the model (PDFs carry no title). */
  title?: string;
  author?: string;
};

/** One lesson stub pulled out of a syllabus. */
export type SyllabusLesson = {
  title: string;
  /** Grouping header (Unit/Module/Part) this lesson sat under, if any. */
  sectionTitle?: string;
};

export type StructuredSyllabus = { lessons: SyllabusLesson[] };

// A quiz question is exactly `ParsedQuestion` — same shape the paste importer
//  produces and `addQuestionsBatch`  consumes. `reasons` rides
// along so the review UI can explain a low-confidence row; it is a superset of
// the { prompt, kind, options, correctIndex } addQuestionsBatch needs.
export type ExtractedQuestion = ParsedQuestion;

export type ExtractedQuiz = {
  title: string;
  questions: ExtractedQuestion[];
};

// Generated quizlets ARE `Quizlet` block payloads (lib/editor/blocks.ts) — the
// same objects the AI-assist lane drops into the composer's :::quizlet block, no mapping.
export type GeneratedQuizlets = { quizlets: Quizlet[] };

/**
 * The whole AI surface. `SimulatedProvider` and `AnthropicProvider` both
 * `implements` this, so tsc enforces signature parity and the real provider
 * drops in behind `getProvider()` with no call-site edits.
 */
/** One design-pass chunk result: the SAME content restructured into the
 *  editor's block dialect (headings/callouts/quizlets/tables — ADR-006
 *  serialization). Never new teaching content (structure, don't invent). */
export type DesignedChunk = { markdown: string };

/** One condense-pass chunk result: study notes for a lecture-transcript chunk,
 *  in the editor's block dialect. SUMMARIZE, never invent. */
export type CondensedChunk = { markdown: string };

export interface AiProvider {
  classifyDocument(input: ClassifyInput): Promise<Classification>;
  structureSyllabus(text: string): Promise<StructuredSyllabus>;
  extractQuizFromText(text: string): Promise<ExtractedQuiz>;
  generateQuizlets(readingMd: string, preset?: CurriculumPreset): Promise<GeneratedQuizlets>;
  designLesson(chunk: string): Promise<DesignedChunk>;
  /** Study notes from ONE chunk of a lecture transcript (summarize, don't
   *  invent): central claims, every scripture reference, views attributed to
   *  named scholars; housekeeping/filler dropped. */
  condenseChunk(chunk: string, preset?: CurriculumPreset): Promise<CondensedChunk>;
  /** Graded multiple-choice questions on the source's CENTRAL claims (not
   *  illustration trivia). Generated from the source; never reprints it. */
  generateGradedQuestions(text: string, preset?: CurriculumPreset): Promise<ExtractedQuiz>;
  /** Worksheet: a preset-weighted mix of activities (with an instructor key
   *  inside each activity). Never reprints the source. */
  generateWorksheet(text: string, preset?: CurriculumPreset): Promise<Worksheet>;
  /** Managed-content chat editing (ADR-016): plain English in, PROPOSED slot
   *  values out. The caller — never the model — applies them, and only after
   *  the same guardian() that gates human edits. */
  proposeSlotChanges(
    input: import("./model-tasks.ts").SlotChangeProposalInput
  ): Promise<import("./model-tasks.ts").SlotChangeProposal>;
}

/**
 * Provider selection (the ONLY place `ANTHROPIC_API_KEY` is read, and only as a
 * presence check). Order:
 *   AI_PROVIDER=simulated  → SimulatedProvider (forced; demos/e2e)
 *   AI_PROVIDER=claude-cli → ClaudeCliProvider (real AI via the local `claude`
 *                            CLI on the developer's subscription — the first opened
 *                            live lane; localhost only, prod
 *                            keeps AI_PROVIDER=simulated until the API lane)
 *   key present            → AnthropicProvider (still a gated stub)
 *   otherwise              → SimulatedProvider
 * `simulated` is the flag the UI badges with.
 */
export function getProvider(): { provider: AiProvider; simulated: boolean } {
  const mode = process.env.AI_PROVIDER;
  if (mode === "claude-cli") {
    return { provider: new ClaudeCliProvider(), simulated: false };
  }
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY);
  if (mode === "simulated" || !hasKey) {
    return { provider: new SimulatedProvider(), simulated: true };
  }
  return { provider: new AnthropicProvider(), simulated: false };
}
