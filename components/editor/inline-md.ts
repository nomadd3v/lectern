"use client";

// Authoring-v2 · inline markdown <-> Lexical bridge (P2.4/P2.5).
// ---------------------------------------------------------------------------
// Ported and hardened from the GATE-A hybrid spike (proven throwaway on branch
// worktree-agent-aa79ea8d4b4cb036f: app/spike/hybrid/lexical-inline.ts). This
// is the whole "translate between our stored inline markdown and Lexical's node
// tree" cost — the inline layer is a narrow, swappable md-in/md-out interface
// (ADR-006). Blocks are NOT Lexical nodes; only text-ish inline content is.
//
// Storage contract (ADR-006 / serialize.ts): the inline subset the app authors
// is **bold**, *italic*, ***bold-italic***, and [label](url) — stored verbatim
// inside the `md`/`items` string fields of the block model. Anything Lexical
// can PRODUCE but markdown-inline cannot carry (underline, strikethrough,
// inline code) is reported as a DROPPED format so the loss is visible in the
// editor chrome, never silent.

import {
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  $isParagraphNode,
  $isTextNode,
  type LexicalNode,
} from "lexical";
import { $createLinkNode, $isLinkNode } from "@lexical/link";

// ---- inline markdown -> token model -----------------------------------------
type Run = { text: string; bold?: boolean; italic?: boolean };
type Segment = Run | { url: string; children: Run[] };

// Split a run of text on **bold**, *italic*, and ***bolditalic*** markers.
// Deliberately small: it mirrors exactly the inline subset serialize.ts emits.
// Plain text between markers is preserved.
function tokenizeEmphasis(text: string): Run[] {
  const runs: Run[] = [];
  const re = /\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index) });
    if (m[1] !== undefined) runs.push({ text: m[1], bold: true, italic: true });
    else if (m[2] !== undefined) runs.push({ text: m[2], bold: true });
    else if (m[3] !== undefined) runs.push({ text: m[3], italic: true });
    last = re.lastIndex;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs.filter((r) => r.text.length > 0);
}

export function parseInline(md: string): Segment[] {
  const segs: Segment[] = [];
  const re = /\[([^\]]+)\]\(([^)]+)\)/g; // [label](url)
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) {
    if (m.index > last) segs.push(...tokenizeEmphasis(md.slice(last, m.index)));
    segs.push({ url: m[2], children: tokenizeEmphasis(m[1]) });
    last = re.lastIndex;
  }
  if (last < md.length) segs.push(...tokenizeEmphasis(md.slice(last)));
  return segs;
}

// ---- token model -> Lexical nodes (pure; SSR-safe, no DOMParser) ------------
// Used as the LexicalComposer initialConfig.editorState initializer, which runs
// inside an editor.update() so the $-prefixed node factories are in scope.
function runToTextNode(r: Run) {
  const t = $createTextNode(r.text);
  if (r.bold) t.toggleFormat("bold");
  if (r.italic) t.toggleFormat("italic");
  return t;
}

/** Seed a single paragraph from inline markdown. `multiline` splits the source
 *  on `\n` into one paragraph per line (matches serializeInline's join). */
export function seedEditorState(md: string, multiline: boolean) {
  return () => {
    const root = $getRoot();
    if (root.getFirstChild() !== null) return; // idempotent
    const lines = multiline ? md.split("\n") : [md];
    for (const line of lines) {
      const p = $createParagraphNode();
      for (const seg of parseInline(line)) {
        if ("url" in seg) {
          const link = $createLinkNode(seg.url);
          for (const r of seg.children) link.append(runToTextNode(r));
          p.append(link);
        } else {
          p.append(runToTextNode(seg));
        }
      }
      root.append(p);
    }
  };
}

// ---- Lexical nodes -> inline markdown ---------------------------------------
// Markdown emphasis markers cannot hug whitespace (`** bold **` renders literal),
// so push any leading/trailing space OUTSIDE the markers.
function wrap(text: string, marker: string): string {
  const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m || m[2] === "") return text; // whitespace-only: never wrap
  return m[1] + marker + m[2] + marker + m[3];
}

function textNodeToMd(node: LexicalNode, dropped: Set<string>): string {
  if (!$isTextNode(node)) return node.getTextContent();
  let text = node.getTextContent();
  // Formats Lexical can produce but markdown-inline cannot carry — report them.
  if (node.hasFormat("underline")) dropped.add("underline");
  if (node.hasFormat("strikethrough")) dropped.add("strikethrough");
  if (node.hasFormat("code")) dropped.add("inline code");
  const bold = node.hasFormat("bold");
  const italic = node.hasFormat("italic");
  if (bold && italic) text = wrap(text, "***");
  else if (bold) text = wrap(text, "**");
  else if (italic) text = wrap(text, "*");
  return text;
}

function inlineChildrenToMd(
  children: LexicalNode[],
  dropped: Set<string>
): string {
  let out = "";
  for (const child of children) {
    if ($isLinkNode(child)) {
      const inner = inlineChildrenToMd(child.getChildren(), dropped);
      out += `[${inner}](${child.getURL()})`;
    } else if ($isTextNode(child)) {
      out += textNodeToMd(child, dropped);
    } else if (child.getTextContent) {
      out += child.getTextContent();
    }
  }
  return out;
}

// Plain-text projection of an inline-markdown fragment (markers stripped, link
// labels kept). Used for the SSR/first-paint placeholder so the mount gate that
// defers Lexical to the client doesn't flash empty or leak raw `**`/`[]()`.
export function inlineToPlainText(md: string): string {
  return md
    .split("\n")
    .map((line) =>
      parseInline(line)
        .map((seg) =>
          "url" in seg ? seg.children.map((r) => r.text).join("") : seg.text
        )
        .join("")
    )
    .join("\n");
}

export type SerializeResult = { md: string; dropped: string[] };

// Call inside editorState.read(). Joins multiple paragraphs with `\n` so a
// single-line field stays single-line while a multi-line paste survives.
export function serializeInline(): SerializeResult {
  const dropped = new Set<string>();
  const root = $getRoot();
  const lines: string[] = [];
  for (const block of root.getChildren()) {
    if ($isParagraphNode(block)) {
      lines.push(inlineChildrenToMd(block.getChildren(), dropped));
    } else {
      lines.push(block.getTextContent());
    }
  }
  return { md: lines.join("\n").trim(), dropped: [...dropped] };
}
