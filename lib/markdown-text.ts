/**
 * Flatten markdown to plain text for preview surfaces (course cards, list
 * excerpts). Descriptions are authored as markdown and rendered properly with
 * <Markdown> on the pages themselves — but a card that line-clamps the raw
 * source shows the syntax instead of the words: "**Fall 2026** ... ## Objectives".
 *
 * Strips syntax rather than rendering it: headings and bullets have no business
 * inside a two-line card, so the answer is plain text, not a smaller <Markdown>.
 */
export function plainExcerpt(markdown: string, maxLength = 200): string {
  const text = markdown
    // fenced code blocks
    .replace(/```[\s\S]*?```/g, " ")
    // images before links, so alt text doesn't survive as a stray word
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    // [label](href) -> label
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    // headings, blockquotes, list markers, thematic breaks
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s{0,3}([-*+]|\d+\.)\s+/gm, "")
    .replace(/^\s{0,3}([-*_])\s*(\1\s*){2,}$/gm, " ")
    // emphasis + inline code. Bold first: ** would otherwise leave a stray *.
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  if (text.length <= maxLength) return text;
  // Cut on a word boundary so the ellipsis doesn't land mid-word.
  const cut = text.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
