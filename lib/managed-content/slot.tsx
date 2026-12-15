import type { ReactNode } from "react";

/**
 * Holds dynamic content in a NON-`children` prop so the managed-content walker
 * — which only descends into `props.children` — passes it through untouched.
 * This lets a managed static subtree embed dynamic holes (markdown, lists,
 * forms) without their runtime strings being turned into editable slots.
 *
 * At manifest-derivation time the factory is called with no args, so `node` is
 * undefined and the slot renders nothing; the surrounding static structure (and
 * therefore every slot id) is identical to render time.
 */
export function Slot({ node }: { node?: ReactNode }): ReactNode {
  return node ?? null;
}
