/**
 * Lesson outline rail support. The outline is read from the markdown source
 * (h2/h3 only) and the renderer stamps matching ids on the same headings, so
 * both sides must slug identically: strip inline syntax → plain text → slug.
 * Duplicate headings get `-2`, `-3`… in document order on both sides.
 */

export type OutlineItem = { id: string; text: string; depth: 2 | 3 };

/** Inline markdown → the text a reader sees. */
export function inlineText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(\*|_)(.+?)\1/g, "$2")
    .replace(/\s+#+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `h-${slug || "section"}`;
}

/** Hands out unique ids in call order — one instance per rendered document. */
export function createSlugger(): (text: string) => string {
  const seen = new Map<string, number>();
  return (text) => {
    const base = slugify(text);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
}

/** ATX h2/h3 headings outside fenced code, in document order. */
export function extractOutline(markdown: string): OutlineItem[] {
  const out: OutlineItem[] = [];
  const slug = createSlugger();
  let fence: string | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) {
      if (fence === null) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const h = line.match(/^\s{0,3}(#{1,6})\s+(.+)$/);
    if (!h) continue;
    const level = h[1].length;
    const text = inlineText(h[2]);
    if (!text) continue;
    // every heading consumes a slug so ids line up with the renderer, which
    // anchors h1–h3; only h2/h3 are listed.
    if (level > 3) continue;
    const id = slug(text);
    if (level === 2 || level === 3) out.push({ id, text, depth: level });
  }
  return out;
}
