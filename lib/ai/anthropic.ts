// Authoring-v2 · Phase 3 · Anthropic API provider (GATE B — OPENED 2026-07-19,
// the owner approved; built per the claude-api skill).
// ---------------------------------------------------------------------------
// The metered Messages-API lane. Prompts, preprocessing, and output clamping
// are SHARED with the claude-cli lane via lib/ai/model-tasks.ts — this file
// owns only the SDK transport. Selection: `getProvider()` returns this class
// when ANTHROPIC_API_KEY is set and AI_PROVIDER is neither "simulated" nor
// "claude-cli" (i.e. prod runs AI_PROVIDER=anthropic; the owner's Mac keeps the
// subscription CLI lane).
//
// Model: claude-sonnet-5 — deliberately matches the CLI lane's `--model
// sonnet` so both lanes have the same quality profile ($3/$15 per MTok;
// these calls are a few thousand tokens each — cents per imported document).
// Non-streaming is fine at this size; the SDK retries 429/5xx itself.
// No "server-only" marker for the same reason as claude-cli.ts (e2e imports
// provider.ts from plain Node); the key never leaves the server environment.

import Anthropic from "@anthropic-ai/sdk";
import { meterRecord } from "./meter.ts";

import { MODEL_INPUT_CHARS } from "./limits.ts";
import type { CurriculumPreset } from "../curriculum/presets/types.ts";
import type {
  AiProvider,
  Classification,
  ClassifyInput,
  CondensedChunk,
  DesignedChunk,
  ExtractedQuiz,
  GeneratedQuizlets,
  StructuredSyllabus,
  Worksheet,
} from "./provider.ts";
import {
  buildPrompt,
  classifyDocumentTask,
  condenseChunkTask,
  designLessonTask,
  extractQuizFromTextTask,
  generateGradedQuestionsTask,
  generateWorksheetTask,
  generateQuizletsTask,
  ModelRefusalError,
  parseModelJson,
  proposeSlotChangesTask,
  structureSyllabusTask,
  type AskFn,
  type AskOpts,
  type SlotChangeProposal,
  type SlotChangeProposalInput,
} from "./model-tasks.ts";

// Models (verified live 2026-12-10 via GET /v1/models). Sonnet 5.5 for
// structured generation ($2/$10 per MTok), Haiku 5.5 for classification
// ($0.10/$0.50). Never send thinking:{type:"disabled"} — Sonnet 5.5 400s on
// it; thinking is adaptive by default and `effort` bounds it.
const MODEL = "claude-sonnet-5-5";
const MODEL_FAST = "claude-haiku-5-5";
// Ceiling covers the largest task output (a designLesson chunk restructure,
// ~3-4k tokens of markdown-in-JSON) PLUS adaptive thinking, which spends from
// the same budget — at 8192 a big design-pass call could burn the whole budget
// thinking and return no text at all (live failure, Superbook chunk
// 2026-07-20). Classification/extraction outputs stay small; the cap is a
// safety ceiling, not a target.
const MAX_TOKENS = 16_384;

let client: Anthropic | null = null;
function getClient(): Anthropic {
  // Lazy: the module is imported wherever provider.ts is, including on hosts
  // with no key (simulated lane) — constructing the client there would throw.
  if (!client) client = new Anthropic(); // reads ANTHROPIC_API_KEY
  return client;
}

async function runModel(prompt: string, opts: AskOpts = {}): Promise<string> {
  const model = opts.tier === "fast" ? MODEL_FAST : MODEL;
  const response = await getClient().messages.create({
    model,
    max_tokens: MAX_TOKENS,
    output_config: { effort: opts.effort ?? "medium" },
    messages: [{ role: "user", content: prompt }],
  });
  meterRecord(
    model,
    response.usage.input_tokens,
    response.usage.output_tokens
  );
  if (response.stop_reason === "refusal") {
    throw new ModelRefusalError("The AI declined to process this document.");
  }
  const text = response.content.find((b) => b.type === "text");
  if (!text) throw new Error("The AI returned no text output.");
  return text.text;
}

const ask: AskFn = async <T>(
  instructions: string,
  payload: string,
  opts?: AskOpts
): Promise<T> => {
  const prompt = buildPrompt(instructions, payload, MODEL_INPUT_CHARS);
  try {
    return parseModelJson<T>(await runModel(prompt, opts));
  } catch (e) {
    // Transport/auth errors won't get better on a reworded retry — rethrow.
    if (e instanceof Anthropic.APIError) throw e;
    return parseModelJson<T>(
      await runModel(
        `${prompt}

REMINDER: your ENTIRE reply must be one valid JSON object. Nothing else.`,
        opts
      )
    );
  }
};

export class AnthropicProvider implements AiProvider {
  async classifyDocument(input: ClassifyInput): Promise<Classification> {
    return classifyDocumentTask(ask, input);
  }
  async structureSyllabus(text: string): Promise<StructuredSyllabus> {
    return structureSyllabusTask(ask, text);
  }
  async extractQuizFromText(text: string): Promise<ExtractedQuiz> {
    return extractQuizFromTextTask(ask, text);
  }
  async generateQuizlets(readingMd: string, preset?: CurriculumPreset): Promise<GeneratedQuizlets> {
    return generateQuizletsTask(ask, readingMd, preset);
  }
  async generateGradedQuestions(text: string, preset?: CurriculumPreset): Promise<ExtractedQuiz> {
    return generateGradedQuestionsTask(ask, text, preset);
  }
  async generateWorksheet(text: string, preset?: CurriculumPreset): Promise<Worksheet> {
    return generateWorksheetTask(ask, text, preset);
  }
  async condenseChunk(chunk: string, preset?: CurriculumPreset): Promise<CondensedChunk> {
    return condenseChunkTask(ask, chunk, preset);
  }
  async designLesson(chunk: string): Promise<DesignedChunk> {
    return designLessonTask(ask, chunk);
  }
  async proposeSlotChanges(
    input: SlotChangeProposalInput
  ): Promise<SlotChangeProposal> {
    return proposeSlotChangesTask(ask, input);
  }
}
