// No "server-only" marker here (unlike read-from-storage.ts): provider.ts must
// stay importable from the plain-Node e2e script, and `node:child_process`
// already makes any client-bundle attempt fail loudly at build time.
import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
  parseModelJson,
  proposeSlotChangesTask,
  structureSyllabusTask,
  type AskFn,
  type SlotChangeProposal,
  type SlotChangeProposalInput,
} from "./model-tasks.ts";

/**
 * ClaudeCliProvider — real AI through the local `claude` CLI in headless
 * print mode (`claude -p --output-format json`), riding the owner's Claude
 * subscription instead of metered API billing. Opened by the owner 2026-07-18 as
 * the FIRST real lane of GATE B; the API lane lives in lib/ai/anthropic.ts.
 * Prompts, preprocessing, and output clamping are SHARED with that lane via
 * lib/ai/model-tasks.ts — this file owns only the CLI transport.
 *
 * SCOPE: works only where the `claude` binary + subscription login exist —
 * the owner's Mac (localhost dev). Prod/Vercel has no CLI: it runs the API lane
 * (or simulated). Selection is `AI_PROVIDER=claude-cli`.
 *
 * Mechanics: prompt goes in via STDIN (no shell interpolation — args are a
 * fixed array, so untrusted document text can never become arguments); the CLI
 * returns an envelope JSON whose `.result` is the model's text, which we
 * require to be a single JSON object (code fences tolerated). One retry with a
 * harder ONLY-JSON instruction on parse failure. 120s timeout per call —
 * classification of a large batch is sequential and can be slow; acceptable
 * for the authoring-side use "for now".
 */

const CLI_TIMEOUT_MS = 120_000;

/**
 * The child `claude -p` is an AGENT fed untrusted document text, so it runs
 * caged (QA finding 2026-07-19, hardening approved by the owner 2026-07-19):
 * empty tool set (`--tools ""`), no user/project settings (`--setting-sources
 * ""` — kills the global auto permission mode and project MCP servers),
 * `--strict-mcp-config` belt-and-braces, and an empty tmp cwd so even a
 * confused child has nothing to look at. Verified live: hardened flags return
 * identical structuring quality (8/8 week extraction on the real syllabus).
 */
function jailDir(): string {
  const dir = join(tmpdir(), "lectern-ai-jail");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function runClaude(prompt: string): Promise<string> {
  // The CLI prefers an API key over subscription auth when one is in the
  // environment — the app's env has ANTHROPIC_API_KEY (for the API lane), so
  // strip Anthropic auth vars to force the subscription login.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.ANTHROPIC_BASE_URL;
  return new Promise((resolve, reject) => {
    const child = execFile(
      "claude",
      [
        "-p",
        "--output-format", "json",
        "--model", "sonnet",
        "--tools", "",
        "--setting-sources", "",
        "--strict-mcp-config",
      ],
      { timeout: CLI_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024, env, cwd: jailDir() },
      (err, stdout) => {
        if (err) {
          reject(
            new Error(
              `claude CLI failed (is the claude binary on PATH and logged in?): ${err.message.slice(0, 200)}`
            )
          );
          return;
        }
        try {
          const envelope = JSON.parse(stdout) as {
            is_error?: boolean;
            result?: string;
          };
          if (envelope.is_error || typeof envelope.result !== "string") {
            reject(new Error("claude CLI returned an error envelope"));
            return;
          }
          resolve(envelope.result);
        } catch {
          reject(new Error("claude CLI returned a non-JSON envelope"));
        }
      }
    );
    child.stdin?.end(prompt);
  });
}

const ask: AskFn = async <T>(instructions: string, payload: string): Promise<T> => {
  // opts (model tier / effort) apply to the metered API lane only.
  const prompt = buildPrompt(instructions, payload, MODEL_INPUT_CHARS);
  try {
    return parseModelJson<T>(await runClaude(prompt));
  } catch {
    return parseModelJson<T>(
      await runClaude(
        `${prompt}

REMINDER: your ENTIRE reply must be one valid JSON object. Nothing else.`
      )
    );
  }
};

export class ClaudeCliProvider implements AiProvider {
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
