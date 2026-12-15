// Pure placement logic for accepted ingest images (no server deps — e2e
// exercises this directly). Given a lesson's blocks and the accepted images
// (with their source page numbers and final storage paths), insert each image
// as an `img` block:
//   1. An image whose page matches a design-pass placeholder callout
//      ("Printed activity — see page N of the original document.") lands
//      directly AFTER that callout — the photo of the page region is the best
//      stand-in for the activity the extraction mangled.
//   2. Everything else is appended at the end after an `hr` divider — grouped,
//      mechanical, no invented headings.

import type { Block } from "../editor/blocks.ts";

export type WeaveImage = {
  /** Final (student-readable) storage path — becomes `storage://<path>`. */
  path: string;
  page?: number;
  alt?: string;
};

const PLACEHOLDER_PAGE = /Printed activity — see page (\d+) of/;

/** Distinct page numbers referenced by design-pass placeholder callouts, in
 *  order of first appearance — the pages worth rendering as full snapshots. */
export function placeholderPages(md: string): number[] {
  const out: number[] = [];
  for (const m of md.matchAll(new RegExp(PLACEHOLDER_PAGE, "g"))) {
    const p = Number(m[1]);
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

export function weaveImages(blocks: Block[], images: WeaveImage[]): Block[] {
  if (images.length === 0) return blocks;

  const imgBlock = (im: WeaveImage): Block => ({
    type: "img",
    alt: im.alt?.trim() || (im.page ? `Page ${im.page} of the original document` : "From the original document"),
    src: `storage://${im.path}`,
  });

  const remaining = [...images];
  const out: Block[] = [];
  for (const block of blocks) {
    out.push(block);
    if (block.type !== "callout") continue;
    const m = block.md.match(PLACEHOLDER_PAGE);
    if (!m) continue;
    const page = Number(m[1]);
    // All images from the placeholder's page follow it, in given order.
    for (let i = 0; i < remaining.length; ) {
      if (remaining[i].page === page) {
        out.push(imgBlock(remaining[i]));
        remaining.splice(i, 1);
      } else {
        i++;
      }
    }
  }

  if (remaining.length > 0) {
    out.push({ type: "hr" });
    for (const im of remaining) out.push(imgBlock(im));
  }
  return out;
}
