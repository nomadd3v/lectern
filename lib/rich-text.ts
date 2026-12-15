// Shared rich-text module (server-safe, pure: no React, no Lexical import).
//
// HOW TO ADOPT ON ANOTHER SURFACE
//   1. Schema: add a nullable `body_json jsonb` next to the existing `body_md text` column
//      (see migration 054 for notes, 063 for discussions). Policies are row-level, so no change.
//   2. Form: render `<RichTextEditor name="bodyJson" ... />` from components/rich-text. It writes
//      the serialized document into a hidden input (or use onChange for autosave UIs).
//   3. Server action: run the submitted string through `sanitizeRichText()` BEFORE storing. Store
//      `result.doc` (JSON) in body_json and `result.text` in body_md. Never store the client's JSON
//      or a client-sent plain text; both are rebuilt here. Check `result.text` for emptiness.
//   4. Render: `<RichTextView json={row.body_json} fallback={row.body_md} />` from
//      components/rich-text. It re-sanitizes and renders React elements (never HTML strings), and
//      falls back to markdown for rows that predate the column.
//   5. Anything else that reads the post (email, search, preview) keeps reading body_md.
//
// The editor's font sizes live in RICH_TEXT_SIZES below: the toolbar and the sanitizer both read
// them, so a size can't be offered without being accepted (or the reverse).

import { z } from "zod";

export const RICH_TEXT_SIZES = [
  { label: "Small", value: "0.875rem" },
  { label: "Normal", value: "" },
  { label: "Large", value: "1.25rem" },
  { label: "Heading", value: "1.625rem" },
] as const;

const ALLOWED_SIZES: ReadonlySet<string> = new Set(
  RICH_TEXT_SIZES.map((s) => s.value).filter((v) => v !== "")
);

/** Lexical text format bits we keep: bold, italic, underline. Everything else is stripped. */
export const FORMAT_BOLD = 1;
export const FORMAT_ITALIC = 2;
export const FORMAT_UNDERLINE = 8;
const ALLOWED_FORMAT = FORMAT_BOLD | FORMAT_ITALIC | FORMAT_UNDERLINE;

/** Cap on the serialized document accepted from a client (discussion posts). */
export const RICH_TEXT_JSON_MAX_CHARS = 102_400;
/** Cap on the derived plain text. */
export const RICH_TEXT_MAX_TEXT_CHARS = 20_000;

const MAX_DEPTH = 12;
const MAX_NODES = 5_000;

export type RichTextNode =
  | { type: "text"; text: string; format: number; style: string }
  | { type: "linebreak" }
  | { type: "paragraph"; children: RichTextNode[] }
  | { type: "list"; listType: "bullet" | "number"; children: RichTextNode[] }
  | { type: "listitem"; children: RichTextNode[] };

export type RichTextDoc = { root: { type: "root"; children: RichTextNode[] } };

/** Minimal shape check for a Lexical document: an object with a root that has children. */
export function isEditorDoc(value: unknown): value is { root: { children: unknown[] } } {
  if (typeof value !== "object" || value === null) return false;
  const root = (value as { root?: unknown }).root;
  if (typeof root !== "object" || root === null) return false;
  return Array.isArray((root as { children?: unknown }).children);
}

/** Keep only `font-size: <allowed size>`; every other declaration (url(), background, ...) is dropped. */
export function sanitizeStyle(style: unknown): string {
  if (typeof style !== "string") return "";
  for (const decl of style.split(";")) {
    const i = decl.indexOf(":");
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).trim();
    if (prop === "font-size" && ALLOWED_SIZES.has(value)) return `font-size: ${value};`;
  }
  return "";
}

class Reject extends Error {}

function rec(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Reject();
  return v as Record<string, unknown>;
}

function kids(v: unknown): unknown[] {
  const c = rec(v).children;
  if (!Array.isArray(c)) throw new Reject();
  return c;
}

type Slot = "block" | "inline" | "list";

function clean(raw: unknown, ctx: { n: number }, depth: number, slot: Slot): RichTextNode {
  if (++ctx.n > MAX_NODES || depth > MAX_DEPTH) throw new Reject();
  const node = rec(raw);
  switch (node.type) {
    case "text": {
      if (slot !== "inline" || typeof node.text !== "string") throw new Reject();
      const f = node.format;
      const format = typeof f === "number" && Number.isInteger(f) && f >= 0 ? f : 0;
      return { type: "text", text: node.text, format: format & ALLOWED_FORMAT, style: sanitizeStyle(node.style) };
    }
    case "linebreak":
      if (slot !== "inline") throw new Reject();
      return { type: "linebreak" };
    case "paragraph":
      if (slot !== "block") throw new Reject();
      return { type: "paragraph", children: kids(node).map((c) => clean(c, ctx, depth + 1, "inline")) };
    case "list":
      if (slot !== "block") throw new Reject();
      return {
        type: "list",
        listType: node.listType === "number" ? "number" : "bullet",
        children: kids(node).map((c) => clean(c, ctx, depth + 1, "list")),
      };
    case "listitem":
      if (slot !== "list") throw new Reject();
      // A list item holds inline content, or (Lexical's nesting shape) a nested list.
      return {
        type: "listitem",
        children: kids(node).map((c) =>
          clean(c, ctx, depth + 1, rec(c).type === "list" ? "block" : "inline")
        ),
      };
    default:
      throw new Reject();
  }
}

/** Sanitize an already-parsed document into a canonical one. Null for anything outside the allow-list. */
export function sanitizeRichDoc(input: unknown): RichTextDoc | null {
  try {
    if (!isEditorDoc(input)) return null;
    const root = rec((input as { root: unknown }).root);
    if (root.type !== "root") return null;
    const ctx = { n: 0 };
    return { root: { type: "root", children: kids(root).map((c) => clean(c, ctx, 1, "block")) } };
  } catch (e) {
    if (e instanceof Reject) return null;
    throw e;
  }
}

function inlineText(nodes: RichTextNode[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.type === "text") out += n.text;
    else if (n.type === "linebreak") out += "\n";
  }
  return out;
}

function listLines(list: Extract<RichTextNode, { type: "list" }>): string[] {
  const lines: string[] = [];
  for (const item of list.children) {
    if (item.type !== "listitem") continue;
    const text = inlineText(item.children);
    if (text) lines.push(text);
    for (const c of item.children) if (c.type === "list") lines.push(...listLines(c));
  }
  return lines;
}

/** Plain-text projection (what goes in body_md): blocks on separate lines, one list item per line. */
export function toPlainText(doc: unknown): string {
  const d = sanitizeRichDoc(doc);
  if (!d) return "";
  const lines: string[] = [];
  for (const b of d.root.children) {
    if (b.type === "paragraph") lines.push(inlineText(b.children));
    else if (b.type === "list") lines.push(...listLines(b));
  }
  return lines.join("\n").replace(/\n+$/, "");
}

export type SanitizeResult =
  | { ok: true; doc: RichTextDoc; text: string }
  | { ok: false; error: string };

/**
 * Validate a client-submitted serialized document. On success `doc` is the rebuilt, canonical
 * document to store in body_json and `text` is the (trimmed) plain text to store in body_md,
 * derived here and never client-sent. Callers check `text` for emptiness.
 */
export function sanitizeRichText(
  raw: unknown,
  opts: { maxJsonChars?: number; maxTextChars?: number } = {}
): SanitizeResult {
  const maxJson = opts.maxJsonChars ?? RICH_TEXT_JSON_MAX_CHARS;
  const maxText = opts.maxTextChars ?? RICH_TEXT_MAX_TEXT_CHARS;
  const str = z.string().max(maxJson, "This post is too large").safeParse(raw);
  if (!str.success) return { ok: false, error: str.error.issues[0].message };
  let value: unknown;
  try {
    value = JSON.parse(str.data);
  } catch {
    return { ok: false, error: "Couldn't read your post. Please try again." };
  }
  const doc = sanitizeRichDoc(value);
  if (!doc) return { ok: false, error: "Your post contains formatting that isn't supported." };
  const text = toPlainText(doc).trim();
  if (text.length > maxText) return { ok: false, error: "This post is too long" };
  return { ok: true, doc, text };
}
