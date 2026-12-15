/**
 * Pure remark-directive transform + sanitize schema for the authoring-v2
 * student render path (P2.3). Extracted from `components/markdown.tsx` so the
 * exact shipped logic can be exercised headlessly by the e2e suite (no JSX).
 *
 * SECURITY (locked decision 12 / ADR-008): there is NO rehype-raw anywhere in
 * the pipeline, so a literal `<lmscallout>` in author text is never parsed as
 * HTML — the only source of these custom tags is THIS trusted plugin. That is
 * what makes widening the sanitize schema to allow the five directive tags
 * safe. The plugin also honors ADR-006's fixes: F2 (text directives render as
 * their literal source, keeping scripture-ref colons) and F3 (the `:::quizlet`
 * body is sliced raw and handed off as an opaque string, never parsed via the
 * markdown AST).
 */

import { defaultSchema } from "rehype-sanitize";
import { SKIP, visit } from "unist-util-visit";

export const KNOWN_DIRECTIVES = new Set([
  "callout",
  "youtube",
  "quizlet",
  "columns",
  "col",
]);

interface DirectiveNode {
  type: string;
  name?: string;
  attributes?: Record<string, string | null | undefined> | null;
  children?: unknown[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
  position?: { start?: { offset?: number }; end?: { offset?: number } };
}

/** Literal source span of a node, for F2 (text directives render as source). */
function sliceSource(source: string, node: DirectiveNode): string {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  if (typeof start === "number" && typeof end === "number") {
    return source.slice(start, end);
  }
  return `:${node.name ?? ""}`;
}

/**
 * Converts allowlisted block directives into custom hast elements (via
 * data.hName), reconstructs text directives as literal source (F2), and DROPS
 * unknown block directives (render nothing). Quizlet bodies are sliced raw (F3).
 */
export function remarkLmsDirectives() {
  return (tree: unknown, file: unknown): void => {
    const source = String((file as { value?: unknown })?.value ?? file ?? "");
    const root = tree as never;

    // Pass 1 — group `:::columns` children at `::col` separators.
    visit(root, "containerDirective", (raw: unknown) => {
      const node = raw as DirectiveNode;
      if (node.name !== "columns") return;
      const groups: unknown[][] = [];
      let current: unknown[] = [];
      for (const child of node.children ?? []) {
        const c = child as DirectiveNode;
        const isSeparator =
          (c.type === "leafDirective" ||
            c.type === "containerDirective" ||
            c.type === "textDirective") &&
          c.name === "col";
        if (isSeparator) {
          groups.push(current);
          current = [];
        } else {
          current.push(child);
        }
      }
      groups.push(current);
      node.children = groups
        .filter((g) => g.length > 0)
        .map((g) => ({ type: "lmscol", data: { hName: "lmscol" }, children: g }));
      node.data = { hName: "lmscolumns", hProperties: {} };
    });

    // Pass 2 — text/leaf/container directives.
    visit(root, (raw: unknown, index: number | undefined, parent: unknown) => {
      const node = raw as DirectiveNode;
      const parentNode = parent as { children: unknown[] } | undefined;

      if (node.type === "textDirective") {
        if (parentNode && typeof index === "number") {
          parentNode.children[index] = {
            type: "text",
            value: sliceSource(source, node),
          };
          return [SKIP, index] as const;
        }
        return;
      }

      if (node.type !== "leafDirective" && node.type !== "containerDirective") return;

      const name = node.name ?? "";
      if (name === "columns" || name === "col") return; // handled in pass 1

      if (!KNOWN_DIRECTIVES.has(name)) {
        if (parentNode && typeof index === "number") {
          parentNode.children.splice(index, 1);
          return [SKIP, index] as const;
        }
        return;
      }

      if (name === "callout") {
        node.data = {
          hName: "lmscallout",
          hProperties: { type: node.attributes?.type ?? "note" },
        };
      } else if (name === "youtube") {
        node.data = {
          hName: "lmsyoutube",
          hProperties: { url: node.attributes?.url ?? "" },
        };
      } else if (name === "quizlet") {
        const full = sliceSource(source, node);
        const lines = full.split("\n");
        lines.shift(); // opening fence line
        if (lines.length && lines[lines.length - 1].trim().startsWith(":::")) {
          lines.pop(); // closing fence
        }
        node.children = []; // do NOT render the DSL body as markdown (F3)
        node.data = {
          hName: "lmsquizlet",
          hProperties: { payload: lines.join("\n") },
        };
      }
    });
  };
}

/** Widened sanitize schema: allows only our five trusted directive tags (and
 *  their specific attributes) plus the `storage:` image protocol. Everything
 *  else stays exactly as the GitHub default schema. */
export const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "lmscallout",
    "lmsyoutube",
    "lmsquizlet",
    "lmscolumns",
    "lmscol",
  ],
  attributes: {
    ...defaultSchema.attributes,
    lmscallout: ["type"],
    lmsyoutube: ["url"],
    lmsquizlet: ["payload"],
  },
  protocols: {
    ...defaultSchema.protocols,
    src: [...(defaultSchema.protocols?.src ?? []), "storage"],
  },
};
