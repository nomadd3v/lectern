// Authoring-v2 · block model (P2.2)
// ---------------------------------------------------------------------------
// The document model for the hybrid WYSIWYG composer (ADR-006, GATE A: hand-
// rolled block shell + Lexical inline). Blocks are NOT Lexical nodes — a new
// block type is a React component + a serialize/parse case, nothing more. The
// inline typing layer stores its output as markdown fragments (`**bold**`,
// `*italic*`, `[text](url)`) inside the `md` string fields; the block *shell*
// is this typed union.
//
// Storage format is markdown + directives in the existing `content_md` columns
// (ADR-006 / build-plan §2 items 8–10). This file is engine-independent: it is
// consumed by the editor shell (P2.4) and by serialize.ts / parse.ts.

/** A single in-lesson knowledge-check question (ungraded — build-plan §2.4). */
export type Quizlet = {
  prompt: string;
  options: string[];
  /** index into `options` of the correct answer */
  correct: number;
  explain?: string;
};

/** One side of a `:::columns` block: either markdown text or a single image. */
export type ColSlot =
  | { kind: "text"; md: string }
  | { kind: "img"; alt: string; src: string };

/**
 * The block union. Every variant round-trips through serialize()/parse().
 *
 * Authoring-first-class blocks (structured lane): h1/h2/h3, p, quote, ul, ol,
 * img, hr, youtube, callout, quizlet, table, columns.
 *
 * Preservation-only blocks (never authored fresh, only produced by parse() to
 * guarantee losslessness):
 *   - `markdown`  — the raw byte-faithful fallback for any construct the block
 *                   model does not structure: fenced/indented code, raw HTML,
 *                   setext headings, h4–h6, footnote/link definitions, YAML,
 *                   or anything else remark yields that we don't recognise.
 *                   serialize() re-emits `md` verbatim.
 *   - `htmlEmbed` — DEFERRED feature (build-plan §2.1); parse-preserved so a
 *                   pre-existing `:::html-embed` survives edits. Never authored
 *                   in v2 (7-item security gate not yet met).
 *   - `unknownDirective` — any `:::name`/`::name`/`:name` we don't handle,
 *                   preserved as literal source (spike finding F2: never render
 *                   an unrecognised directive as nothing).
 */
export type Block =
  | { type: "h1"; md: string }
  | { type: "h2"; md: string }
  | { type: "h3"; md: string }
  | { type: "p"; md: string }
  | { type: "quote"; md: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "img"; alt: string; src: string } // src: storage://… or https://…
  | { type: "hr" }
  | { type: "youtube"; url: string; title?: string }
  | { type: "callout"; variant: string; md: string }
  | { type: "quizlet"; questions: Quizlet[] }
  | { type: "table"; rows: string[][] } // rows[0] is the header row
  | { type: "columns"; left: ColSlot; right: ColSlot }
  // preservation-only (see docblock above):
  | { type: "markdown"; md: string }
  | { type: "htmlEmbed"; code: string }
  | { type: "unknownDirective"; name: string; raw: string };

export type BlockType = Block["type"];
