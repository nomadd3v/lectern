// Library module: web to md.
import "server-only";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
import { MAX_MARKDOWN_BYTES } from "./url-guard";

/**
 * Shared readability→turndown extraction, used by the URL fetch route (and
 * reusable by any HTML-bearing ingest source). linkedom is preferred over jsdom
 * for weight; turndown bundles @mixmark-io/domino so it needs no separate DOM.
 *
 * SECURITY NOTE: the markdown returned here is NOT "safe to store". It is
 * untrusted authored content that still passes through the app's existing
 * `rehype-sanitize` (default schema) at RENDER time and, per the ingest design,
 * through the P3.4 accept-lane's sanitize before it becomes lesson content.
 * Readability drops <script>/<style> as a side effect of article extraction;
 * we additionally strip a few dangerous elements defensively before turndown.
 * This is layered defense, not the primary boundary.
 */

const turndown = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  bulletListMarker: "-",
});

// Drop elements turndown would otherwise pass through as raw content.
turndown.remove(["script", "style", "noscript", "iframe", "object", "embed"]);

export type WebExtraction = { title?: string; markdown: string };

/** Clamp to a sane byte length so a huge page can't produce a multi-MB row. */
function clampMarkdown(md: string): string {
  // Byte-accurate clamp (multibyte-safe): trim to MAX_MARKDOWN_BYTES bytes.
  const bytes = Buffer.from(md, "utf8");
  if (bytes.length <= MAX_MARKDOWN_BYTES) return md.trim();
  return Buffer.from(bytes.subarray(0, MAX_MARKDOWN_BYTES))
    .toString("utf8")
    .trim();
}

/**
 * Parse an HTML string into { title, markdown }. Throws on a page with no
 * extractable article body — caller returns a clean 4xx.
 */
export function htmlToMarkdown(html: string): WebExtraction {
  const { document } = parseHTML(html);

  let article: ReturnType<Readability["parse"]> = null;
  try {
    // Readability mutates the DOM; give it the parsed document.
    article = new Readability(document).parse();
  } catch {
    article = null;
  }

  const contentHtml = article?.content?.trim();
  if (!contentHtml) {
    // Fall back to the whole body if readability found no article; still gets
    // scripts/styles stripped by the turndown `remove` list.
    const bodyHtml = document.body?.innerHTML ?? "";
    if (!bodyHtml.trim()) {
      throw new Error("no extractable content");
    }
    return {
      title: article?.title || document.title || undefined,
      markdown: clampMarkdown(turndown.turndown(bodyHtml)),
    };
  }

  return {
    title: article?.title || document.title || undefined,
    markdown: clampMarkdown(turndown.turndown(contentHtml)),
  };
}

export { turndown };
