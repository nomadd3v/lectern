// Library module: extract pdf.
import "server-only";
import { loadPdfParse } from "./pdf-runtime";
import { MAX_BYTES } from "./url-guard";

/**
 * Extract text from a PDF Buffer (read FROM Storage via readIngestFile — never a
 * request body) and reflow it into markdown paragraphs.
 *
 * PDF text comes out line-broken by visual layout, not by paragraph, so we apply
 * heuristics: join hard-wrapped lines within a block, treat blank lines and page
 * boundaries as paragraph breaks, and undo hyphenated line-break splits. Result
 * is plain markdown paragraphs (no headings inferred — that stays a reviewer/AI
 * job in the P3.3/P3.4 lanes).
 *
 * SECURITY (F9): a malformed/encrypted PDF returns a clean error, never crashes
 * the caller. Size-capped pre-parse; deeper parser-DoS hardening is noted as
 * residual risk in ADR-007.
 */
export async function extractPdf(buffer: Buffer): Promise<{ markdown: string }> {
  if (buffer.length > MAX_BYTES) {
    throw new Error("pdf exceeds size cap");
  }

  let rawText: string;
  try {
    const parser = new (await loadPdfParse())({ data: new Uint8Array(buffer) });
    const result = await parser.getText();
    // Prefer per-page text joined with page breaks so page boundaries become
    // paragraph breaks; fall back to the concatenated string.
    rawText =
      result.pages && result.pages.length > 0
        ? stripRunningHeads(result.pages.map((p) => p.text ?? "")).join("\n\n")
        : (result.text ?? "");
  } catch (e) {
    throw new Error(
      `pdf parse failed: ${e instanceof Error ? e.message : "unknown"}`
    );
  }

  const markdown = reflowToParagraphs(rawText);
  if (!markdown) throw new Error("pdf produced no extractable text");
  return { markdown };
}

/** Header/footer comparison key: digits and punctuation dropped, case folded. */
function headKey(line: string): string {
  return line.toLowerCase().replace(/[^a-z]+/g, " ").trim();
}

/** A line that is only a page number (arabic, or a short roman numeral). */
const BARE_PAGE_NUMBER = /^\s*(?:\d{1,4}|[ivxlc]{1,7})\s*$/i;

/**
 * Remove running heads, folios and page numbers BEFORE reflow (they sit on
 * the first/last lines of each page and otherwise glue onto the prose:
 * "25 1 The Goal of Preaching The Glory of God In September 1966...").
 *
 * A first/last-two-lines candidate is dropped when its digit-free key repeats
 * on at least 2 other pages (books alternate two heads: verso/recto), or when
 * it is nothing but a page number. A leading folio glued to the head
 * ("27 The Goal of Preaching") is covered by the same digit-free key. Only
 * documents of 3+ pages are analysed for repeats, so a one-page file keeps
 * every line.
 */
export function stripRunningHeads(pages: string[]): string[] {
  const lineSets = pages.map((p) =>
    p.replace(/\r\n?/g, "\n").split("\n")
  );
  const edgeIdx = (lines: string[]): number[] => {
    const nonEmpty = lines
      .map((l, i) => ({ l, i }))
      .filter((x) => x.l.trim().length > 0);
    return [...nonEmpty.slice(0, 2), ...nonEmpty.slice(-2)].map((x) => x.i);
  };
  const keyPages = new Map<string, Set<number>>();
  lineSets.forEach((lines, pi) => {
    for (const i of edgeIdx(lines)) {
      const k = headKey(lines[i]);
      if (k.length < 3 || lines[i].trim().length > 90) continue;
      if (!keyPages.has(k)) keyPages.set(k, new Set());
      keyPages.get(k)!.add(pi);
    }
  });
  const repeating = new Set<string>();
  if (pages.length >= 3) {
    for (const [k, set] of keyPages) if (set.size >= 3 || (set.size >= 2 && pages.length <= 6)) repeating.add(k);
  }
  return lineSets.map((lines) => {
    const drop = new Set<number>();
    for (const i of edgeIdx(lines)) {
      const raw = lines[i];
      if (BARE_PAGE_NUMBER.test(raw)) drop.add(i);
      else if (repeating.has(headKey(raw)) && raw.trim().length <= 90) drop.add(i);
    }
    return lines.filter((_, i) => !drop.has(i)).join("\n");
  });
}

/** Turn layout-line-broken PDF text into markdown paragraphs. */
function reflowToParagraphs(text: string): string {
  // Scanned reprints mark line-end hyphenation with "¬" (and soft hyphens).
  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replace(/\f/g, "\n\n")
    .replace(/[¬\u00AD][ \t]*\n?[ \t]*/g, "");
  const blocks = normalized.split(/\n{2,}/);

  const paragraphs: string[] = [];
  for (const block of blocks) {
    const joined = block
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      // Undo hyphenated line-break splits: "exam-" + "ple" -> "example".
      .reduce((acc, line) => {
        if (acc.endsWith("-")) return acc.slice(0, -1) + line;
        return acc ? `${acc} ${line}` : line;
      }, "");
    const collapsed = joined.replace(/[ \t]{2,}/g, " ").trim();
    if (collapsed) paragraphs.push(collapsed);
  }

  // A page break can land mid-sentence: the page text is joined with a blank
  // line, so "...but that" / "for now a full..." became two paragraphs. Re-join
  // when the first does not end a sentence and the next starts lowercase.
  const merged: string[] = [];
  for (const para of paragraphs) {
    const prev = merged[merged.length - 1];
    if (
      prev !== undefined &&
      !/[.!?:;"”’)\]*]$/.test(prev) &&
      /^[a-z]/.test(para)
    ) {
      merged[merged.length - 1] = `${prev} ${para}`;
    } else {
      merged.push(para);
    }
  }

  return merged.join("\n\n").trim();
}
