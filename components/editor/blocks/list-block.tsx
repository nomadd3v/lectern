"use client";

// List block (P2.5). ul/ol toggle + add/remove items. Each item is a
// single-line inline editor (inline bold/italic/link work; Enter is blocked so
// no newline can demote the whole list to a raw markdown block — parse.ts
// isSimpleList).

import { Plus, Trash2 } from "lucide-react";
import { InlineEditor } from "@/components/editor/inline-editor";
import { Button } from "@/components/ui/button";
import type { Block } from "@/lib/editor/blocks";
import type { BlockEditorProps } from "@/components/editor/types";
import { selectClass } from "@/components/editor/types";

type ListBlock = Extract<Block, { type: "ul" | "ol" }>;

export function ListBlock({
  block,
  onChange,
  ctx,
}: BlockEditorProps<ListBlock>): React.ReactElement {
  const setItem = (i: number, md: string) => {
    const items = [...block.items];
    items[i] = md;
    onChange({ ...block, items });
  };
  const removeItem = (i: number) =>
    onChange({
      ...block,
      items: block.items.filter((_, j) => j !== i),
    });
  const addItem = () => onChange({ ...block, items: [...block.items, ""] });

  return (
    <div className="flex flex-col gap-1.5">
      <select
        aria-label="List type"
        value={block.type}
        onChange={(e) =>
          onChange({ ...block, type: e.target.value as ListBlock["type"] })
        }
        className={selectClass + " w-fit"}
      >
        <option value="ul">Bulleted</option>
        <option value="ol">Numbered</option>
      </select>
      <ul className="flex flex-col gap-1">
        {block.items.map((item, i) => (
          <li key={i} className="flex items-baseline gap-2">
            <span className="w-5 shrink-0 text-right text-sm text-muted-foreground">
              {block.type === "ol" ? `${i + 1}.` : "•"}
            </span>
            <div className="min-w-0 flex-1">
              <InlineEditor
                value={item}
                onChange={(md) => setItem(i, md)}
                onDropped={ctx.onDropped}
                singleLine
                placeholder="List item…"
                className="text-sm text-foreground"
              />
            </div>
            <button
              type="button"
              aria-label="Remove item"
              onClick={() => removeItem(i)}
              disabled={block.items.length <= 1}
              className="shrink-0 text-muted-foreground hover:text-destructive disabled:opacity-30"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={addItem}
        className="w-fit text-muted-foreground"
      >
        <Plus className="h-3.5 w-3.5" />
        Add item
      </Button>
    </div>
  );
}
