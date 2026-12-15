// Smart formatter for staff announcements: Mark posts
// bland flat-text walls; one model call at post time turns them into styled
// markdown (bold/italics/headings/lists + the renderer's :::callout color
// blocks) without changing his words. Best-effort by design — any failure
// falls back to the raw text so posting never breaks on the AI's account.
//
// Not routed through lib/ai/provider.ts: that seam is the ingestion lane
// (classify/extract/design tasks with a simulated fallback + CLI parity).
// This is a single cosmetic transform with a raw-text fallback — a provider
// abstraction would add surface without adding safety.

import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-opus-5";
// Announcements cap at 20k chars; formatted output ≈ input + markup. Thinking
// (on by default on this model) spends from the same budget — leave headroom.
const MAX_TOKENS = 8_192;
// Below this the text can't meaningfully be "formatted" — skip the call.
const MIN_CHARS = 120;
const MIN_EDIT_CHARS = 80;
const MIN_EDIT_RATIO = 0.15;

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) client = new Anthropic(); // reads ANTHROPIC_API_KEY
  return client;
}

export function enhancementConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/**
 * Creation is enhanced once the body is long enough to benefit. For a future
 * edit path, ignore typo-sized changes: at least 80 characters or 15% of the
 * previous body must have changed before another metered call is made.
 */
export function shouldEnhanceAnnouncement(
  previous: string | null,
  next: string
): boolean {
  const current = next.trim();
  if (current.length < MIN_CHARS) return false;
  if (previous === null) return true;

  const before = previous.trim();
  let prefix = 0;
  while (
    prefix < before.length &&
    prefix < current.length &&
    before[prefix] === current[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < current.length - prefix &&
    before[before.length - 1 - suffix] === current[current.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const changed = Math.max(before.length, current.length) - prefix - suffix;
  return changed >= MIN_EDIT_CHARS || changed / Math.max(before.length, 1) >= MIN_EDIT_RATIO;
}

function words(text: string): string[] {
  return text.toLocaleLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
}

function preservesWording(before: string, after: string): boolean {
  const original = words(before);
  const formatted = words(
    after.replace(/^:::[^\n]*$/gm, "").replace(/^#{1,6}\s+/gm, "")
  );
  return (
    original.length === formatted.length &&
    original.every((word, index) => word === formatted[index])
  );
}

const INSTRUCTIONS = `You format seminary announcements. You will receive the plain text of an announcement exactly as a staff member typed it. Return the SAME announcement as tastefully formatted markdown.

Rules:
- Preserve the author's wording verbatim. You may fix nothing, rephrase nothing, add no sentences, drop no sentences. Formatting only.
- Available formatting: **bold** for key phrases (book titles, dates, deadlines, action items), *italics* for gentle emphasis, short ### headings ONLY if the text clearly has distinct sections, hyphen lists ONLY if the text enumerates items, > blockquotes for quoted material.
- For a sentence that is a warning/deadline or a helpful reassurance, you may wrap it in a callout block:
:::callout{type=attention}
The sentence, verbatim.
:::
Types: note, tip, attention, warning. Prefer attention for important neutral notices and reserve warning for genuine risk or consequences. At most one callout per announcement, and only when a sentence genuinely warrants it.
- Be restrained: a short announcement may need only two or three bolded phrases. Never bold whole sentences. No emoji, no horizontal rules, no headings for single-paragraph text.
- Return ONLY the formatted markdown. No preamble, no code fence.`;

/**
 * One call per announcement. Returns formatted markdown, or null when the
 * call is skipped (unconfigured/too short) or unusable — callers fall back
 * to the raw text.
 */
export async function enhanceAnnouncement(raw: string): Promise<string | null> {
  const text = raw.trim();
  if (!enhancementConfigured() || !shouldEnhanceAnnouncement(null, text)) return null;

  try {
    const response = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      betas: ["server-side-fallback-2026-06-01"],
      fallbacks: [{ model: "claude-opus-4-8" }],
      output_config: { effort: "low" },
      system: INSTRUCTIONS,
      messages: [{ role: "user", content: text }],
    });
    if (response.stop_reason === "refusal") return null;
    const block = response.content.find((b) => b.type === "text");
    if (!block) return null;

    let out = block.text.trim();
    // Strip a stray wrapping fence if the model adds one anyway.
    const fenced = out.match(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/);
    if (fenced) out = fenced[1].trim();

    // Sanity: formatting should not meaningfully grow or shrink the content.
    if (out.length < text.length * 0.7 || out.length > text.length * 1.8) {
      return null;
    }
    if (!preservesWording(text, out)) return null;
    return out;
  } catch (err) {
    console.error("[announcements] enhancement failed:", err);
    return null;
  }
}
