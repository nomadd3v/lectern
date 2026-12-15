// Read-only render of a rich-text document (see lib/rich-text.ts for the adoption recipe).
//
// The stored JSON is re-sanitized on every render (defence in depth: a row written by anything
// other than the sanitizing server action still can't smuggle a node, format or style) and turned
// into plain React elements. No Lexical instance, no HTML strings, no dangerouslySetInnerHTML:
// text is always a React text child, and the only style ever applied is a whitelisted font-size.
// Rows without a (valid) document render `fallback` as markdown (default) or plain text.

import { Markdown } from "@/components/markdown";
import {
  FORMAT_BOLD,
  FORMAT_ITALIC,
  FORMAT_UNDERLINE,
  RICH_TEXT_SIZES,
  sanitizeRichDoc,
  type RichTextNode,
} from "@/lib/rich-text";

const SIZE_OF = new Set<string>(RICH_TEXT_SIZES.map((s) => s.value));

function renderNode(node: RichTextNode, key: number): React.ReactNode {
  switch (node.type) {
    case "text": {
      const m = /^font-size: ([^;]+);$/.exec(node.style);
      const fontSize = m && SIZE_OF.has(m[1]) ? m[1] : undefined;
      const cls = [
        node.format & FORMAT_BOLD ? "font-semibold" : "",
        node.format & FORMAT_ITALIC ? "italic" : "",
        node.format & FORMAT_UNDERLINE ? "underline" : "",
      ]
        .filter(Boolean)
        .join(" ");
      if (!cls && !fontSize) return node.text;
      return (
        <span key={key} className={cls || undefined} style={fontSize ? { fontSize } : undefined}>
          {node.text}
        </span>
      );
    }
    case "linebreak":
      return <br key={key} />;
    case "paragraph":
      return (
        <p key={key} className="my-0 min-h-[1lh]">
          {node.children.map(renderNode)}
        </p>
      );
    case "list": {
      const Tag = node.listType === "number" ? "ol" : "ul";
      return (
        <Tag key={key} className={node.listType === "number" ? "my-1 list-decimal pl-6" : "my-1 list-disc pl-6"}>
          {node.children.map(renderNode)}
        </Tag>
      );
    }
    case "listitem": {
      // Lexical nests a list inside its own list item; render that item without a bullet.
      const nested = node.children.length === 1 && node.children[0].type === "list";
      return (
        <li key={key} className={nested ? "list-none" : undefined}>
          {node.children.map(renderNode)}
        </li>
      );
    }
  }
}

export function RichTextView({
  json,
  fallback = "",
  fallbackFormat = "markdown",
}: {
  /** Stored document (body_json), or null/undefined for rows that predate it. */
  json?: unknown;
  /** Legacy body (body_md), used when there is no valid document. */
  fallback?: string;
  fallbackFormat?: "markdown" | "plain";
}): React.ReactElement {
  const doc = json == null ? null : sanitizeRichDoc(json);
  if (!doc) {
    return fallbackFormat === "plain" ? (
      <p className="whitespace-pre-wrap text-sm">{fallback}</p>
    ) : (
      <Markdown>{fallback}</Markdown>
    );
  }
  return (
    <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">
      {doc.root.children.map(renderNode)}
    </div>
  );
}
