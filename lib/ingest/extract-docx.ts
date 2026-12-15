// Library module: extract docx.
import "server-only";
import * as mammoth from "mammoth";
import { turndown } from "./web-to-md";
import { MAX_BYTES } from "./url-guard";

/**
 * Convert a .docx Buffer (read FROM Storage via readIngestFile — never a request
 * body) to markdown. mammoth emits HTML; we run it through the same turndown
 * instance the web path uses, which strips <script>/<style>/<iframe> defensively.
 *
 * SECURITY (security-review F9): mammoth's HTML is UNTRUSTED; this markdown is
 * not "safe to store" — it still passes the app's render-time `rehype-sanitize`
 * and the P3.4 accept-lane sanitize before becoming lesson content. A malformed
 * file returns a clean error, never crashes the caller. Zip-bomb / XXE hardening
 * of the underlying docx XML is NOT yet applied here — see the residual-risk
 * note in ADR-007; the size cap below is the only pre-parse bound today.
 */
export async function extractDocx(buffer: Buffer): Promise<{ markdown: string }> {
  if (buffer.length > MAX_BYTES) {
    throw new Error("docx exceeds size cap");
  }
  let html: string;
  try {
    const result = await mammoth.convertToHtml({ buffer });
    html = result.value ?? "";
  } catch (e) {
    throw new Error(
      `docx parse failed: ${e instanceof Error ? e.message : "unknown"}`
    );
  }
  const markdown = turndown.turndown(html).trim();
  if (!markdown) throw new Error("docx produced no content");
  return { markdown };
}
