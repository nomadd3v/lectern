// Authoring-v2 · serialize (P2.2): block model → markdown + directives.
// ---------------------------------------------------------------------------
// Direct string building (the mockup's proven serialize direction), inverted by
// parse.ts. Storage stays markdown + directives in `content_md`; NO HTML is
// ever emitted for normal content (build-plan §2.10). The `:::quizlet` body is
// a bespoke DSL emitted by THIS code only, never through a markdown AST (F3).
//
// Normalization contract (round-trip is idempotent on the SERIALIZED form —
// serialize(parse(serialize(b))) === serialize(b) — not necessarily byte-equal
// to arbitrary legacy source). Intentional normalizations, each safe because
// parse() re-derives the same block:
//   - unordered list markers → "- "; ordered list markers → "1." "2." …
//   - blocks are joined by exactly one blank line ("\n\n")
//   - blocks that serialize to empty/whitespace are dropped
//   - headings emit a single ATX form ("# ", "## ", "### ")
// Raw `markdown` blocks (fenced code, HTML, h4–h6, setext, definitions, …) are
// re-emitted byte-for-byte from their preserved source.

import type { Block, ColSlot } from "./blocks.ts";

/** Escape `|` inside a GFM table cell so it doesn't start a new column. */
const escPipe = (s: string) => s.replace(/\|/g, "\\|");

function colPart(c: ColSlot): string {
  return c.kind === "img" ? `![${c.alt}](${c.src})` : c.md;
}

export function serializeBlock(b: Block): string {
  switch (b.type) {
    case "h1":
      return `# ${b.md}`;
    case "h2":
      return `## ${b.md}`;
    case "h3":
      return `### ${b.md}`;
    case "p":
      return b.md;
    case "quote":
      return b.md
        .split("\n")
        .map((l) => `> ${l}`)
        .join("\n");
    case "ul":
      return b.items.map((i) => `- ${i}`).join("\n");
    case "ol":
      return b.items.map((i, n) => `${n + 1}. ${i}`).join("\n");
    case "img":
      return `![${b.alt}](${b.src})`;
    case "hr":
      return "---";
    case "youtube": {
      // F1: emit `:::youtube{url=…}` as a CLOSED container. An *unclosed*
      // container directive swallows the next block up to the following `:::`.
      // `title` (optional, from oEmbed autofill) is carried as a second
      // attribute so it survives save/reload. A literal `"` inside a quoted
      // directive attribute breaks remark-directive parsing, so straight double
      // quotes are normalized to a typographic `”` — an intentional, safe
      // normalization (parse() re-derives the same block; idempotent thereafter).
      const title = b.title?.trim();
      const titleAttr = title
        ? ` title="${title.replace(/"/g, "”")}"`
        : "";
      return `:::youtube{url="${b.url}"${titleAttr}}\n:::`;
    }
    case "callout":
      return `:::callout{type=${b.variant}}\n${b.md}\n:::`;
    case "quizlet":
      // Bespoke DSL (F3) — never fed through the markdown AST on read either.
      return (
        ":::quizlet\n" +
        b.questions
          .map((q) => {
            // The DSL is line-based: embedded newlines (common in AI text)
            // would split any field into continuation lines, and option text
            // with a leading literal `*` would read back as the correct-
            // marker — flatten whitespace everywhere, escape the star on
            // options (the parser un-escapes `\*`).
            const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
            const opts = q.options
              .map(
                (o, i) =>
                  `- ${i === q.correct ? "* " : ""}${flat(o).replace(/^\*/, "\\*")}`
              )
              .join("\n");
            const explain =
              q.explain && q.explain.trim()
                ? `\nExplain: ${flat(q.explain)}`
                : "";
            return `Q: ${flat(q.prompt)}\n${opts}${explain}`;
          })
          .join("\n\n") +
        "\n:::"
      );
    case "table": {
      const [head, ...rows] = b.rows;
      const line = (r: string[]) => `| ${r.map(escPipe).join(" | ")} |`;
      const sep = `| ${head.map(() => "---").join(" | ")} |`;
      return [line(head), sep, ...rows.map(line)].join("\n");
    }
    case "columns":
      return `:::columns\n::col\n${colPart(b.left)}\n::col\n${colPart(
        b.right
      )}\n:::`;
    case "markdown":
      // Byte-faithful passthrough of preserved source.
      return b.md;
    case "htmlEmbed":
      return `:::html-embed\n${b.code}\n:::`;
    case "unknownDirective":
      return b.raw;
  }
}

export function serialize(blocks: Block[]): string {
  return blocks
    .map(serializeBlock)
    .filter((s) => s && s.trim())
    .join("\n\n");
}
