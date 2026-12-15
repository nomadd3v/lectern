// Library module: staff guide.
import "server-only";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";

/**
 * Staff Guide content: markdown files in `content/staff-guide/*.md`, each with
 * a tiny frontmatter block (title, order, summary). Parsed by hand to avoid a
 * dependency; the format is deliberately limited to single-line `key: value`.
 */

export type GuidePage = {
  slug: string;
  title: string;
  order: number;
  summary: string;
};

const GUIDE_DIR = path.join(process.cwd(), "content", "staff-guide");
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parse(slug: string, raw: string): { page: GuidePage; body: string } {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta: Record<string, string> = {};
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return {
    page: {
      slug,
      title: meta.title || slug,
      order: Number(meta.order) || 999,
      summary: meta.summary || "",
    },
    body: m ? m[2] : raw,
  };
}

/** All guide pages, in `order`. */
export const listGuidePages = cache(async (): Promise<GuidePage[]> => {
  const files = (await readdir(GUIDE_DIR)).filter((f) => f.endsWith(".md"));
  const pages = await Promise.all(
    files.map(async (f) => {
      const slug = f.slice(0, -3);
      const raw = await readFile(path.join(GUIDE_DIR, f), "utf8");
      return parse(slug, raw).page;
    }),
  );
  return pages.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
});

/** One guide page, or null for an unknown/invalid slug (never touches the fs for bad slugs). */
export async function getGuidePage(
  slug: string,
): Promise<{ page: GuidePage; body: string } | null> {
  if (!SLUG_RE.test(slug)) return null;
  try {
    const raw = await readFile(path.join(GUIDE_DIR, `${slug}.md`), "utf8");
    return parse(slug, raw);
  } catch {
    return null;
  }
}
