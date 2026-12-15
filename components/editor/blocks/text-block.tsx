"use client";

// Text + heading blocks (P2.5). Both use the Lexical inline editor. Headings are
// single-line (Enter blocked — round-trip correctness, see inline-editor.tsx)
// and carry a level select (H1/H2/H3) that swaps the block type in place.

import { InlineEditor } from "@/components/editor/inline-editor";
import type { Block } from "@/lib/editor/blocks";
import type { BlockEditorProps } from "@/components/editor/types";
import { selectClass } from "@/components/editor/types";

type TextBlock = Extract<Block, { type: "p" }>;
type HeadingBlock = Extract<Block, { type: "h1" | "h2" | "h3" }>;

export function TextBlock({
  block,
  onChange,
  ctx,
  onSlash,
}: BlockEditorProps<TextBlock> & { onSlash?: () => void }): React.ReactElement {
  return (
    <InlineEditor
      value={block.md}
      onChange={(md) => onChange({ ...block, md })}
      onDropped={ctx.onDropped}
      onSlash={onSlash}
      placeholder="Write something, or press / for blocks…"
      className="text-sm leading-relaxed text-foreground"
    />
  );
}

const HEADING_STYLE: Record<HeadingBlock["type"], string> = {
  h1: "text-2xl font-bold",
  h2: "text-xl font-bold",
  h3: "text-lg font-semibold",
};

export function HeadingBlock({
  block,
  onChange,
  ctx,
}: BlockEditorProps<HeadingBlock>): React.ReactElement {
  return (
    <div className="flex items-start gap-2">
      <select
        aria-label="Heading level"
        value={block.type}
        onChange={(e) =>
          onChange({ ...block, type: e.target.value as HeadingBlock["type"] })
        }
        className={selectClass}
      >
        <option value="h1">H1</option>
        <option value="h2">H2</option>
        <option value="h3">H3</option>
      </select>
      <div className="min-w-0 flex-1">
        <InlineEditor
          value={block.md}
          onChange={(md) => onChange({ ...block, md })}
          onDropped={ctx.onDropped}
          singleLine
          placeholder="Heading"
          className={HEADING_STYLE[block.type] + " text-foreground"}
        />
      </div>
    </div>
  );
}
