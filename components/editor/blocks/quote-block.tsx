"use client";

// Quote block (P2.5). Multi-line inline editor styled to approximate the
// student blockquote (components/markdown.tsx prose-lms). Enter is allowed;
// serializeInline joins lines with `\n` and serialize.ts prefixes each with `> `.

import { InlineEditor } from "@/components/editor/inline-editor";
import type { Block } from "@/lib/editor/blocks";
import type { BlockEditorProps } from "@/components/editor/types";

type QuoteBlock = Extract<Block, { type: "quote" }>;

export function QuoteBlock({
  block,
  onChange,
  ctx,
}: BlockEditorProps<QuoteBlock>): React.ReactElement {
  return (
    <div className="border-l-4 border-primary/40 pl-4">
      <InlineEditor
        value={block.md}
        onChange={(md) => onChange({ ...block, md })}
        onDropped={ctx.onDropped}
        placeholder="Quote…"
        className="text-sm italic text-muted-foreground"
      />
    </div>
  );
}
