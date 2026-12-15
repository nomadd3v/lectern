"use client";

// Insert menu (P2.4). The ＋ affordance between/after blocks and the target of
// the `/` command in an empty text block. Lists the authorable block types; each
// entry is a factory producing a fresh Block. Preservation-only types
// (markdown/htmlEmbed/unknownDirective) are intentionally NOT insertable — they
// exist only so parse() can round-trip legacy/foreign source.

import { useEffect, useRef, useState } from "react";
import {
  Heading,
  Image as ImageIcon,
  List,
  Minus,
  Quote,
  Table as TableIcon,
  Type,
  Columns2,
  Youtube,
  Info,
  ListChecks,
  BookMarked,
} from "lucide-react";
import type { Block } from "@/lib/editor/blocks";
import { ExcerptPicker } from "@/components/editor/excerpt-picker";

export interface Insertable {
  type: Block["type"];
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  make: () => Block;
}

export const INSERTABLE: Insertable[] = [
  { type: "p", label: "Text", icon: Type, make: () => ({ type: "p", md: "" }) },
  { type: "h2", label: "Heading", icon: Heading, make: () => ({ type: "h2", md: "" }) },
  { type: "ul", label: "Bulleted list", icon: List, make: () => ({ type: "ul", items: [""] }) },
  { type: "ol", label: "Numbered list", icon: ListChecks, make: () => ({ type: "ol", items: [""] }) },
  { type: "quote", label: "Quote", icon: Quote, make: () => ({ type: "quote", md: "" }) },
  { type: "callout", label: "Callout", icon: Info, make: () => ({ type: "callout", variant: "tip", md: "" }) },
  { type: "img", label: "Image", icon: ImageIcon, make: () => ({ type: "img", alt: "", src: "" }) },
  { type: "youtube", label: "YouTube", icon: Youtube, make: () => ({ type: "youtube", url: "" }) },
  { type: "table", label: "Table", icon: TableIcon, make: () => ({ type: "table", rows: [["Header 1", "Header 2"], ["", ""]] }) },
  { type: "columns", label: "Columns", icon: Columns2, make: () => ({ type: "columns", left: { kind: "text", md: "" }, right: { kind: "text", md: "" } }) },
  { type: "quizlet", label: "Knowledge check", icon: ListChecks, make: () => ({ type: "quizlet", questions: [{ prompt: "", options: ["", ""], correct: 0 }] }) },
  { type: "hr", label: "Divider", icon: Minus, make: () => ({ type: "hr" }) },
];

export function InsertMenu({
  onPick,
  onClose,
  courseId,
}: {
  onPick: (make: () => Block) => void;
  onClose: () => void;
  /** When present, an "Excerpt" entry opens the saved-excerpt picker (P3.5). */
  courseId?: string;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    function onDown(e: PointerEvent) {
      // The picker renders INSIDE ref, so its clicks count as "inside" and
      // never dismiss the menu — the outside-click close still works normally.
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        // Escape backs out of the picker first, then closes the menu.
        if (pickerOpen) setPickerOpen(false);
        else onClose();
      }
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose, pickerOpen]);

  return (
    <div
      ref={ref}
      role="menu"
      className="absolute z-20 mt-1 grid w-64 grid-cols-2 gap-0.5 rounded-lg border border-border bg-popover p-1 shadow-lg"
    >
      {INSERTABLE.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.type + item.label}
            type="button"
            role="menuitem"
            onClick={() => onPick(item.make)}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
          >
            <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
            {item.label}
          </button>
        );
      })}

      {courseId && (
        <button
          type="button"
          role="menuitem"
          onClick={() => setPickerOpen(true)}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
        >
          <BookMarked className="h-4 w-4 shrink-0 text-muted-foreground" />
          Excerpt
        </button>
      )}

      {courseId && pickerOpen && (
        <ExcerptPicker
          courseId={courseId}
          onPick={(block) => {
            setPickerOpen(false);
            onPick(() => block);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
}
