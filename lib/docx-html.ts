// Library module: docx html.
import "server-only";
import * as mammoth from "mammoth";
import { parseHTML } from "linkedom";

/**
 * Word (.docx) -> sanitized HTML for the in-app viewer.
 *
 * mammoth's output is UNTRUSTED (it is derived from a user-uploaded file), so
 * it never reaches the page without passing `sanitizeDocxHtml`: an allowlist of
 * structural tags, a tiny allowlist of attributes, http(s)/mailto links only,
 * and images only as inline `data:image/*` URIs (which is what mammoth emits).
 */

const MAX_DOCX_BYTES = 25 * 1024 * 1024;

const ALLOWED_TAGS = new Set([
  "p", "br", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "strong", "b",
  "em", "i", "u", "s", "sub", "sup", "blockquote", "table", "thead", "tbody",
  "tfoot", "tr", "th", "td", "a", "img", "hr", "span", "div",
]);
// Tags removed together with their contents.
const DROP_WITH_CONTENT = new Set([
  "script", "style", "iframe", "object", "embed", "svg", "math", "form", "link",
  "meta", "template", "noscript", "base", "title", "head",
]);
const ALLOWED_ATTRS: Record<string, string[]> = {
  a: ["href", "title"],
  img: ["src", "alt"],
  td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan"],
  ol: ["start"],
};

function safeHref(v: string): boolean {
  return /^(https?:|mailto:|#)/i.test(v.trim());
}
function safeImg(v: string): boolean {
  return /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i.test(v.trim());
}

export function sanitizeDocxHtml(html: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const clean = (parent: Element): void => {
    for (const node of Array.from(parent.childNodes) as ChildNode[]) {
      if (node.nodeType === 3) continue; // text
      if (node.nodeType !== 1) {
        node.remove(); // comments, PIs, etc.
        continue;
      }
      const el = node as Element;
      const tag = el.tagName.toLowerCase();
      if (DROP_WITH_CONTENT.has(tag)) {
        el.remove();
        continue;
      }
      clean(el); // children first
      if (!ALLOWED_TAGS.has(tag)) {
        // Unknown wrapper: keep the text/children, drop the element.
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        el.remove();
        continue;
      }
      const allowed = ALLOWED_ATTRS[tag] ?? [];
      for (const attr of Array.from(el.attributes) as Attr[]) {
        if (!allowed.includes(attr.name.toLowerCase())) el.removeAttribute(attr.name);
      }
      if (tag === "a") {
        const href = el.getAttribute("href");
        if (!href || !safeHref(href)) el.removeAttribute("href");
        else {
          el.setAttribute("target", "_blank");
          el.setAttribute("rel", "noopener noreferrer");
        }
      }
      if (tag === "img") {
        const src = el.getAttribute("src");
        if (!src || !safeImg(src)) {
          el.remove();
          continue;
        }
        el.setAttribute("loading", "lazy");
      }
    }
  };
  clean(document.body as unknown as Element);
  return document.body.innerHTML;
}

/** Fetch bytes from an already-authorised signed URL and convert to safe HTML. */
export async function docxUrlToHtml(signedUrl: string): Promise<string> {
  const res = await fetch(signedUrl, { cache: "no-store" });
  if (!res.ok) throw new Error(`docx fetch failed: ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_DOCX_BYTES) throw new Error("docx too large");
  const result = await mammoth.convertToHtml({ buffer }, { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => p.subtitle:fresh"] });
  return sanitizeDocxHtml(result.value ?? "");
}

export function isDocx(mime: string | null | undefined, name?: string | null): boolean {
  return (
    (mime ?? "").toLowerCase() ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    /\.docx$/i.test(name ?? "")
  );
}
