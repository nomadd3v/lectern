"use client";

// Authoring-v2 · Phase 3 · Excerpt picker (P3.5).
// ---------------------------------------------------------------------------
// Opened from the editor's ＋ insert menu. Fetches the course's saved excerpts
// (listExcerpts server action) on open and inserts the chosen one as an
// ATTRIBUTED QUOTE — the existing `quote` Block, its md set to the passage with
// the source appended as an em-dash attribution line. NO new Block type, no
// directive: storage stays plain markdown (`> text` / `> — source`); the
// excerpt library is authoring-side only (ADR-007). Rendered as a child of the
// InsertMenu's ref container so the menu's outside-click handler treats clicks
// here as "inside" and doesn't dismiss it.

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { listExcerpts, type Excerpt } from "@/lib/actions/excerpts";
import type { Block } from "@/lib/editor/blocks";

/** Build the attributed-quote block markdown from an excerpt. */
export function excerptToQuoteBlock(excerpt: Excerpt): Block {
  const md = excerpt.source
    ? `${excerpt.text}\n— ${excerpt.source}`
    : excerpt.text;
  return { type: "quote", md };
}

export function ExcerptPicker({
  courseId,
  onPick,
  onClose,
}: {
  courseId: string;
  onPick: (block: Block) => void;
  onClose: () => void;
}): React.ReactElement {
  const [excerpts, setExcerpts] = useState<Excerpt[] | null>(null);

  useEffect(() => {
    let live = true;
    void listExcerpts(courseId).then((rows) => {
      if (live) setExcerpts(rows);
    });
    return () => {
      live = false;
    };
  }, [courseId]);

  return (
    <div className="absolute left-0 top-0 z-30 w-72 rounded-lg border border-border bg-popover p-1 shadow-lg">
      <div className="flex items-center justify-between px-2 py-1.5">
        <p className="text-xs font-semibold">Insert a saved excerpt</p>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          Back
        </button>
      </div>

      {excerpts === null ? (
        <p className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </p>
      ) : excerpts.length === 0 ? (
        <p className="px-2 py-3 text-xs text-muted-foreground">
          No saved excerpts yet. Add them on the Import tab, then drop them in
          here.
        </p>
      ) : (
        <ul className="max-h-64 overflow-y-auto">
          {excerpts.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => onPick(excerptToQuoteBlock(e))}
                className="flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-muted"
              >
                <span className="line-clamp-2 text-sm">{e.text}</span>
                {e.source && (
                  <span className="text-xs text-muted-foreground">
                    — {e.source}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
