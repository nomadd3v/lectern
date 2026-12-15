"use client";

// Table block (P2.5). Visual grid of editable cells → the `table` block's
// rows[][] (rows[0] is the header). Cells are plain text inputs: serialize.ts
// escapes any literal `|`, and inline emphasis in a cell is uncommon enough that
// a Lexical instance per cell isn't worth the weight. +row / +col and per
// row/col delete controls.

import { Plus, X } from "lucide-react";
import type { Block } from "@/lib/editor/blocks";
import type { BlockEditorProps } from "@/components/editor/types";

type TableBlock = Extract<Block, { type: "table" }>;

export function TableBlock({
  block,
  onChange,
}: BlockEditorProps<TableBlock>): React.ReactElement {
  const cols = block.rows[0]?.length ?? 0;

  const setCell = (r: number, c: number, v: string) => {
    const rows = block.rows.map((row) => [...row]);
    rows[r][c] = v;
    onChange({ ...block, rows });
  };
  const addRow = () =>
    onChange({ ...block, rows: [...block.rows, block.rows[0].map(() => "")] });
  const addCol = () =>
    onChange({ ...block, rows: block.rows.map((r) => [...r, ""]) });
  const deleteRow = (r: number) =>
    onChange({ ...block, rows: block.rows.filter((_, i) => i !== r) });
  const deleteCol = (c: number) =>
    onChange({ ...block, rows: block.rows.map((row) => row.filter((_, i) => i !== c)) });

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <table className="border-collapse text-sm">
          <tbody>
            {/* column delete controls */}
            <tr>
              <td className="w-6" />
              {Array.from({ length: cols }).map((_, c) => (
                <td key={c} className="p-0.5 text-center">
                  <button
                    type="button"
                    aria-label={`Delete column ${c + 1}`}
                    onClick={() => deleteCol(c)}
                    disabled={cols <= 1}
                    className="text-muted-foreground hover:text-destructive disabled:opacity-30"
                  >
                    <X className="mx-auto h-3 w-3" />
                  </button>
                </td>
              ))}
            </tr>
            {block.rows.map((row, r) => (
              <tr key={r}>
                <td className="p-0.5 text-center align-middle">
                  <button
                    type="button"
                    aria-label={`Delete row ${r + 1}`}
                    onClick={() => deleteRow(r)}
                    disabled={block.rows.length <= 1}
                    className="text-muted-foreground hover:text-destructive disabled:opacity-30"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </td>
                {row.map((cell, c) => (
                  <td key={c} className="border border-border p-0">
                    <input
                      value={cell}
                      onChange={(e) => setCell(r, c, e.target.value)}
                      placeholder={r === 0 ? "Header" : ""}
                      className={
                        "w-full min-w-24 bg-transparent px-2 py-1.5 outline-none focus:bg-muted/50 " +
                        (r === 0 ? "bg-muted font-semibold" : "")
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
        >
          <Plus className="h-3 w-3" /> Row
        </button>
        <button
          type="button"
          onClick={addCol}
          className="inline-flex items-center gap-1 rounded-md border border-input px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
        >
          <Plus className="h-3 w-3" /> Column
        </button>
      </div>
    </div>
  );
}
