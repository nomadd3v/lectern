// Library module: extract pdf images.
import "server-only";
import { createHash } from "node:crypto";
import { loadPdfParse } from "./pdf-runtime";
import { MAX_BYTES } from "./url-guard";

/**
 * Extract embedded raster images from a PDF Buffer (read FROM Storage, same
 * contract as extract-pdf.ts). pdf-parse's getImage() hands back ready-encoded
 * PNGs per page — this filters decoration-sized fragments, dedupes repeated
 * art (print spreads reuse backgrounds/banners across pages) by content hash,
 * and caps the total. Mechanical only — no model involved (the "mechanical
 * ingest point", product decision 2026-07-20).
 */
export type ExtractedPdfImage = {
  png: Buffer;
  page: number;
  width: number;
  height: number;
  /** Content hash (sha1/16) — stable across re-extractions for idempotent
   *  Storage paths. */
  hash: string;
};

// Shorter side under this is a bullet/icon/border fragment, not a photo.
const MIN_DIMENSION = 200;
// Hard cap per document — a 52-page workbook yields hundreds of fragments.
const MAX_IMAGES = 60;
// Per page, keep only the N largest qualifying images while scanning (bounds
// memory) — final selection is round-robin below.
const PER_PAGE_KEEP = 3;
// Some pdf.js image objects NEVER resolve (live hang: Superbook page 11,
// 2026-07-20 — a whole-document getImage() awaited one forever at 0% CPU).
// Extraction therefore goes page-by-page with a per-page timeout: a poisoned
// page is skipped, the rest of the document still yields its photos.
const PAGE_TIMEOUT_MS = 8_000;
const TOTAL_BUDGET_MS = 120_000;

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

export async function extractPdfImages(buffer: Buffer): Promise<ExtractedPdfImage[]> {
  if (buffer.length > MAX_BYTES) {
    throw new Error("pdf exceeds size cap");
  }
  try {
    const parser = new (await loadPdfParse())({ data: new Uint8Array(buffer) });
    const info = await withTimeout(parser.getInfo(), PAGE_TIMEOUT_MS);
    const totalPages = info.total ?? 0;

    // Pass 1: scan every page (timeout-guarded), keeping the PER_PAGE_KEEP
    // largest qualifying images per page, deduped by content hash.
    const seen = new Set<string>();
    const byPage: ExtractedPdfImage[][] = [];
    const started = Date.now();
    for (let p = 1; p <= totalPages; p++) {
      if (Date.now() - started > TOTAL_BUDGET_MS) break;
      let result;
      try {
        result = await withTimeout(parser.getImage({ partial: [p] }), PAGE_TIMEOUT_MS);
      } catch {
        continue; // hung or unreadable page — skip it, keep the rest
      }
      const keepers: ExtractedPdfImage[] = [];
      for (const page of result.pages ?? []) {
        for (const image of page.images ?? []) {
          if (!image?.data || !image.width || !image.height) continue;
          if (Math.min(image.width, image.height) < MIN_DIMENSION) continue;
          const png = Buffer.from(image.data);
          const hash = createHash("sha1").update(png).digest("hex").slice(0, 16);
          if (seen.has(hash)) continue;
          seen.add(hash);
          keepers.push({ png, page: page.pageNumber, width: image.width, height: image.height, hash });
        }
      }
      keepers.sort((a, b) => b.width * b.height - a.width * a.height);
      if (keepers.length > 0) byPage.push(keepers.slice(0, PER_PAGE_KEEP));
    }

    // Pass 2: round-robin selection: every page's largest image first, then
    // second-largest, … until the cap. A long document gets whole-document
    // coverage instead of exhausting the cap on its first pages.
    const out: ExtractedPdfImage[] = [];
    for (let rank = 0; rank < PER_PAGE_KEEP && out.length < MAX_IMAGES; rank++) {
      for (const keepers of byPage) {
        if (out.length >= MAX_IMAGES) break;
        if (keepers[rank]) out.push(keepers[rank]);
      }
    }
    out.sort((a, b) => a.page - b.page);
    return out;
  } catch (e) {
    throw new Error(
      `pdf image extraction failed: ${e instanceof Error ? e.message : "unknown"}`
    );
  }
}
