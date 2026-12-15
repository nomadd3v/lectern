// Library module: render pdf pages.
import "server-only";
import { createHash } from "node:crypto";
import { loadPdfParse } from "./pdf-runtime";
import { MAX_BYTES } from "./url-guard";

/**
 * Render whole PDF pages to PNGs (pdf-parse getScreenshot). This is the rail
 * for printed activities: their content is vector paths + text (no embedded
 * bitmap exists to extract — live finding, Superbook p.12 letter-code puzzle
 * 2026-07-20), so the page RENDER is the only faithful image of the game.
 * Same timeout posture as extract-pdf-images.ts: a page that hangs is
 * skipped, the rest still render.
 */
export type RenderedPdfPage = {
  png: Buffer;
  page: number;
  width: number;
  height: number;
  hash: string;
};

// scale 2 ≈ 1000×1440 px per page — crisp enough to read puzzle text inline.
const RENDER_SCALE = 2;
const PAGE_TIMEOUT_MS = 10_000;
// A 30-day workbook legitimately placeholders 13+ activities (live: 13 pages,
// 2026-07-21, when this was 12 and the schema hard-failed the whole call).
const MAX_PAGES = 20;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("page timed out")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export async function renderPdfPages(
  buffer: Buffer,
  pages: number[]
): Promise<RenderedPdfPage[]> {
  if (buffer.length > MAX_BYTES) {
    throw new Error("pdf exceeds size cap");
  }
  const wanted = [...new Set(pages)].filter((p) => Number.isInteger(p) && p > 0).slice(0, MAX_PAGES);
  const parser = new (await loadPdfParse())({ data: new Uint8Array(buffer) });
  const out: RenderedPdfPage[] = [];
  for (const p of wanted) {
    let result;
    try {
      result = await withTimeout(
        parser.getScreenshot({ partial: [p], scale: RENDER_SCALE }),
        PAGE_TIMEOUT_MS
      );
    } catch {
      continue; // hung/unrenderable page — skip
    }
    const page = result.pages?.[0];
    if (!page?.data) continue;
    const png = Buffer.from(page.data);
    out.push({
      png,
      page: page.pageNumber ?? p,
      width: page.width ?? 0,
      height: page.height ?? 0,
      hash: createHash("sha1").update(png).digest("hex").slice(0, 16),
    });
  }
  return out;
}
