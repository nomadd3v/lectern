// Library module: walk.
import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { slotId } from "@/lib/managed-content/ids";
import type { SlotDef } from "@/lib/managed-content/types";

/**
 * Pure element-tree walker for managed content (no I/O).
 *
 * Walks a STATIC JSX subtree, replacing string text nodes with DB overrides
 * (keyed by a structural slot id) and — in edit mode — tagging each editable
 * string with a `data-mc` span so a client overlay can edit it in place.
 *
 * Path scheme (structural identity, stable across text edits): a `/`-joined
 * chain of `tag:nthOfThatTagAmongSiblings` segments from the wrapper root,
 * where tag = host tag name (`div`, `p`, `h1`…) or `Component.name || "c"` for
 * function-component elements. The final segment is `#text:i`, i = index among
 * the *string* children of the text's parent. The slot id is `slotId(path)`.
 * Because ids key on position, not content, editing a string never moves its id.
 *
 * LIMITATION — component internals are frozen. For a function-component element
 * (e.g. `<Card>`, `<CardTitle>`) the walker does NOT invoke the component; it
 * only descends into the element's `props.children`. Text that lives inside a
 * component's own implementation (not passed as children) is never seen and
 * cannot be managed. Wrapper components that pass children through (Card,
 * CardTitle, etc.) work fine; only text hard-coded inside a component body is
 * off-limits. Keep managed copy as literal JSX children in the subtree.
 */
export function applyManagedContent(
  node: ReactNode,
  content: Record<string, string>,
  opts: { mark: boolean; collect?: SlotDef[] }
): ReactNode {
  const out = walkSiblings([node], "", "Text", content, opts);
  return out.length === 1 ? out[0] : out;
}

const HEADING = /^h[1-6]$/;

/** tag name used in the structural path. */
function tagOf(el: ReactElement): string {
  const type = el.type;
  if (typeof type === "string") return type;
  const named = type as { name?: string; displayName?: string };
  return named.name || named.displayName || "c";
}

/**
 * Flatten a children collection into a flat sibling list, expanding arrays and
 * Fragments transparently (they carry no structural identity of their own).
 * Host/component elements are kept opaque (recursed into separately). null /
 * undefined / booleans are dropped, matching React's own child semantics.
 */
function flatten(children: ReactNode): ReactNode[] {
  const flat: ReactNode[] = [];
  Children.forEach(children, (child) => {
    if (child == null || typeof child === "boolean") return;
    if (isValidElement(child) && child.type === Fragment) {
      flat.push(...flatten((child.props as { children?: ReactNode }).children));
      return;
    }
    flat.push(child);
  });
  return flat;
}

function walkSiblings(
  children: ReactNode,
  parentPath: string,
  label: string,
  content: Record<string, string>,
  opts: { mark: boolean; collect?: SlotDef[] }
): ReactNode[] {
  const flat = flatten(children);
  const tagCounts: Record<string, number> = {};
  const out: ReactNode[] = [];
  let stringIndex = 0;
  let keySeq = 0;

  for (const child of flat) {
    if (typeof child === "string") {
      const i = stringIndex++;
      if (child.trim() === "") {
        out.push(child); // pure whitespace: keep, never manage
        continue;
      }
      const path = `${parentPath}/#text:${i}`;
      const id = slotId(path);
      const original = child;
      const text = content[id] !== undefined ? content[id] : original;
      if (opts.collect) opts.collect.push({ id, path, original, label });
      if (opts.mark) {
        out.push(
          <span key={`mc-${keySeq++}`} data-mc={id} data-mc-original={original}>
            {text}
          </span>
        );
      } else {
        out.push(text);
      }
      continue;
    }

    if (!isValidElement(child)) {
      out.push(child); // numbers, portals, anything opaque: untouched
      continue;
    }

    const tag = tagOf(child);
    const n = tagCounts[tag] ?? 0;
    tagCounts[tag] = n + 1;
    const childPath = parentPath
      ? `${parentPath}/${tag}:${n}`
      : `${tag}:${n}`;
    out.push(
      walkElement(child, childPath, label, content, opts, `mc-${keySeq++}`)
    );
  }

  return out;
}

function walkElement(
  el: ReactElement,
  path: string,
  parentLabel: string,
  content: Record<string, string>,
  opts: { mark: boolean; collect?: SlotDef[] },
  key: string
): ReactNode {
  const type = el.type;
  const props = el.props as { children?: ReactNode };

  // Never descend into raw text-holding elements that must stay literal.
  if (type === "script" || type === "style") {
    return cloneElement(el, { key });
  }

  // No children to walk — pass the element through untouched (icons, inputs…).
  if (!("children" in (el.props as object))) {
    return cloneElement(el, { key });
  }

  // Nearest-ancestor label: a heading tag wins over the inherited context; a
  // paragraph resets to "Text"; anything else inherits.
  let label = parentLabel;
  if (typeof type === "string") {
    if (HEADING.test(type)) label = "Heading";
    else if (type === "p") label = "Text";
  }

  const newChildren = walkSiblings(props.children, path, label, content, opts);
  return cloneElement(el, { key }, ...newChildren);
}
