// Authoring-v2 · parse (P2.2): markdown + directives → block model.
// ---------------------------------------------------------------------------
// Inverts serialize.ts and, critically, loads EVERY existing `content_md`
// losslessly — legacy plain-markdown lessons predate the block editor and must
// survive editing (build-plan §2, P2.2 row). Nothing is ever dropped: any
// construct the block model doesn't structure falls back to a raw `markdown`
// block that re-emits byte-for-byte.
//
// LANE DISCIPLINE (this is what makes parse(serialize(blocks)) ≡ blocks hold):
// every mdast node type is assigned to EXACTLY ONE lane — structured OR raw —
// never both. If a node type could land in either, a raw-preserved instance
// would re-parse as the structured form and break the round-trip. Assignment:
//   heading  → h1/h2/h3 IF ATX (`#…`) and depth ≤ 3; else raw (setext, h4–h6)
//   paragraph→ img (single-image) or p
//   blockquote → quote
//   list     → ul/ol IF "simple" (tight, single-paragraph items); else raw
//   table    → table
//   thematicBreak → hr
//   containerDirective → youtube/callout/quizlet/columns/htmlEmbed/unknown
//   leaf/textDirective → unknownDirective (F2: never render as nothing)
//   code, html, definition, footnoteDefinition, yaml, EVERYTHING ELSE → raw
// The raw lane is closed under round-trip because each of its node types
// re-parses to itself (a fenced-code slice parses back to a `code` node, etc.).
//
// Two spike findings are load-bearing here:
//   F2 — remark-directive parses `:word` in prose as a text directive, so
//        "2 Timothy 2:14" loses ":14" if rebuilt from mdast text nodes. We
//        recover block/cell/quote text by RAW-SLICING the source via
//        node.position offsets, preserving colons and inline markdown.
//   F3 — the `:::quizlet` body is a bespoke DSL; remark mangles it (`- * x`
//        becomes a nested list, `Explain:` glues onto the previous option), so
//        we raw-slice the container body and parse the DSL ourselves.

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkDirective from "remark-directive";
import type { Block, ColSlot, Quizlet } from "./blocks.ts";

// mdast/remark nodes are loosely typed; a local alias keeps the code readable.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkDirective);

function rawSlice(md: string, node: Node): string {
  if (!node?.position) return "";
  return md.slice(node.position.start.offset, node.position.end.offset);
}

/** Fallback: preserve a node's exact source as a raw markdown block. */
function rawBlock(md: string, node: Node): Block {
  return { type: "markdown", md: rawSlice(md, node) };
}

// Recover a table cell from its RAW source span (colons + inline markdown
// preserved), then unescape the pipes serialize() escaped.
function cellText(md: string, cell: Node): string {
  const kids = cell.children || [];
  if (!kids.length) return "";
  const start = kids[0].position.start.offset;
  const end = kids[kids.length - 1].position.end.offset;
  return md.slice(start, end).replace(/\\\|/g, "|").trim();
}

// Inner body of a container directive, minus the opening `:::name{…}` fence
// line and the closing `:::` line.
function directiveBody(md: string, node: Node): string {
  const raw = rawSlice(md, node);
  const lines = raw.split("\n");
  lines.shift(); // ':::name{...}'
  if (lines.length && lines[lines.length - 1].trim() === ":::") lines.pop();
  return lines.join("\n").trim();
}

function parseQuizletBody(body: string): Quizlet[] {
  return body
    .split(/\n\s*\n/)
    .map((chunk) => {
      const lines = chunk.split("\n");
      let prompt = "";
      const options: string[] = [];
      let correct = 0;
      let explain: string | undefined;
      for (const line of lines) {
        const q = line.match(/^Q:\s?(.*)$/);
        const e = line.match(/^Explain:\s?(.*)$/);
        const o = line.match(/^-\s+(\*\s+)?(.*)$/);
        if (q) prompt = q[1];
        else if (e) explain = e[1];
        else if (o) {
          if (o[1]) correct = options.length;
          // `\*` un-escapes to a literal leading star (serialize escapes it
          // so option text can't read as the correct-marker).
          options.push(o[2].replace(/^\\\*/, "*"));
        }
      }
      return { prompt, options, correct, explain };
    })
    .filter((q) => q.prompt || q.options.length);
}

function imageColOrText(md: string, node: Node): ColSlot {
  if (
    node.type === "paragraph" &&
    node.children?.length === 1 &&
    node.children[0].type === "image"
  ) {
    const img = node.children[0];
    return { kind: "img", alt: img.alt || "", src: img.url };
  }
  return { kind: "text", md: rawSlice(md, node).trim() };
}

function parseColumns(md: string, node: Node): Block {
  // Each ::col marker OPENS a column; its content is the next non-marker
  // child. Two adjacent ::col markers mean the first column is EMPTY — an
  // empty slot must still be pushed, or a right-only fill collapses into
  // `left` on reload (QA 2026-07-19: filled-right/empty-left swapped sides).
  const slots: ColSlot[] = [];
  let pendingSep = false;
  for (const child of node.children || []) {
    if (child.type === "leafDirective" && child.name === "col") {
      if (pendingSep) slots.push({ kind: "text", md: "" });
      pendingSep = true;
      continue;
    }
    if (pendingSep) {
      slots.push(imageColOrText(md, child));
      pendingSep = false;
    }
  }
  if (pendingSep) slots.push({ kind: "text", md: "" });
  return {
    type: "columns",
    left: slots[0] ?? { kind: "text", md: "" },
    right: slots[1] ?? { kind: "text", md: "" },
  };
}

function stripMarker(line: string): string {
  return line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, "").trim();
}

// A "simple" list is tight, with every item a single paragraph whose text fits
// on one line. Only simple lists become structured ul/ol (whose canonical
// re-emit round-trips). Loose lists, nested lists, and multi-line items are
// raw-preserved so no legacy structure is flattened or lost.
function isSimpleList(md: string, node: Node): boolean {
  if (node.spread) return false;
  for (const item of node.children || []) {
    if (item.spread) return false;
    const kids = item.children || [];
    if (kids.length !== 1 || kids[0].type !== "paragraph") return false;
    if (rawSlice(md, kids[0]).includes("\n")) return false;
  }
  return (node.children || []).length > 0;
}

function parseListItemText(md: string, item: Node): string {
  // item is known-simple: one single-line paragraph. Raw-slice + strip marker.
  return stripMarker(rawSlice(md, item)).trim();
}

export function parse(md: string): Block[] {
  const tree = processor.parse(md);
  const blocks: Block[] = [];

  for (const node of tree.children as Node[]) {
    switch (node.type) {
      case "heading": {
        const raw = rawSlice(md, node);
        // ATX only (starts with `#`) and depth ≤ 3. Setext headings and
        // h4–h6 have no block-model home → raw-preserve them byte-faithfully.
        if (!raw.startsWith("#") || node.depth > 3) {
          blocks.push(rawBlock(md, node));
          break;
        }
        const text = raw.replace(/^#{1,6}\s+/, "").trim();
        const type = node.depth === 1 ? "h1" : node.depth === 2 ? "h2" : "h3";
        blocks.push({ type, md: text });
        break;
      }
      case "paragraph": {
        if (node.children?.length === 1 && node.children[0].type === "image") {
          const img = node.children[0];
          blocks.push({ type: "img", alt: img.alt || "", src: img.url });
        } else {
          blocks.push({ type: "p", md: rawSlice(md, node).trim() });
        }
        break;
      }
      case "blockquote": {
        const text = rawSlice(md, node)
          .split("\n")
          .map((l) => l.replace(/^>\s?/, ""))
          .join("\n")
          .trim();
        blocks.push({ type: "quote", md: text });
        break;
      }
      case "list": {
        if (!isSimpleList(md, node)) {
          blocks.push(rawBlock(md, node));
          break;
        }
        const items = (node.children || []).map((it: Node) =>
          parseListItemText(md, it)
        );
        blocks.push({ type: node.ordered ? "ol" : "ul", items });
        break;
      }
      case "table": {
        const rows = (node.children || []).map((row: Node) =>
          (row.children || []).map((cell: Node) => cellText(md, cell))
        );
        blocks.push({ type: "table", rows });
        break;
      }
      case "thematicBreak": {
        blocks.push({ type: "hr" });
        break;
      }
      case "containerDirective": {
        if (node.name === "youtube") {
          const title = node.attributes?.title as string | undefined;
          blocks.push({
            type: "youtube",
            url: (node.attributes?.url as string) || "",
            // Only carry `title` when present, so a title-less youtube stays a
            // bare {type,url} block (keeps the round-trip deep-equal exact).
            ...(title ? { title } : {}),
          });
        } else if (node.name === "callout") {
          blocks.push({
            type: "callout",
            variant: (node.attributes?.type as string) || "note",
            md: directiveBody(md, node),
          });
        } else if (node.name === "quizlet") {
          blocks.push({
            type: "quizlet",
            questions: parseQuizletBody(directiveBody(md, node)),
          });
        } else if (node.name === "columns") {
          blocks.push(parseColumns(md, node));
        } else if (node.name === "html-embed") {
          blocks.push({ type: "htmlEmbed", code: directiveBody(md, node) });
        } else {
          blocks.push({
            type: "unknownDirective",
            name: node.name,
            raw: rawSlice(md, node),
          });
        }
        break;
      }
      case "leafDirective":
      case "textDirective": {
        // F2: preserve as literal source; never render an unknown directive as
        // nothing. (A stray `::col` outside `:::columns` lands here too.)
        blocks.push({
          type: "unknownDirective",
          name: node.name,
          raw: rawSlice(md, node),
        });
        break;
      }
      // code, html, definition, footnoteDefinition, yaml, and anything else we
      // don't structure → raw-preserve byte-faithfully (losslessness law).
      default:
        blocks.push(rawBlock(md, node));
        break;
    }
  }

  return blocks;
}
