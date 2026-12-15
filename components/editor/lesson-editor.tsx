"use client";

// Authoring-v2 · LessonEditor shell (P2.4 — the hybrid's block shell).
// ---------------------------------------------------------------------------
// Hand-rolled, app-owned block editor. parse(initialMd) → Block[] state → per
// block editors → serialize() on every change. Blocks are NOT Lexical nodes;
// the inline typing surface (components/editor/inline-editor.tsx) is Lexical.
// ALL serialization goes through lib/editor/{parse,serialize}.ts (round-trip
// law is e2e-enforced) — this file never emits markdown itself.
//
// Two consumption modes (like the old MarkdownEditor):
//   • controlled — pass `onChange(md)`; the future composer (P2.7) autosaves.
//   • form-field — pass `name`; a hidden input carries the serialized markdown
//     so it composes with a plain server-action <form> / AuthForm.
//
// STABLE KEYS: blocks are held as { k, b } wrappers with a monotonic key that
// travels with the block through insert/delete/reorder. This is load-bearing —
// index keys would remap uncontrolled Lexical instances to the wrong content on
// reorder (silent corruption; invisible to typecheck/build).

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  GripVertical,
  MoreVertical,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash2,
} from "lucide-react";
import type { Block } from "@/lib/editor/blocks";
import { parse } from "@/lib/editor/parse";
import { serialize } from "@/lib/editor/serialize";
import { cn } from "@/lib/utils";
import type { EditorCtx } from "./types";
import { InsertMenu } from "./insert-menu";
import { TextBlock, HeadingBlock } from "./blocks/text-block";
import { QuoteBlock } from "./blocks/quote-block";
import { CalloutBlock } from "./blocks/callout-block";
import { ListBlock } from "./blocks/list-block";
import { TableBlock } from "./blocks/table-block";
import { ImageBlock } from "./blocks/image-block";
import { YouTubeBlock } from "./blocks/youtube-block";
import { ColumnsBlock } from "./blocks/columns-block";
import { QuizletBlock } from "./blocks/quizlet-block";

// --- keyed block wrappers ----------------------------------------------------
interface Keyed {
  k: string;
  b: Block;
}
let keySeq = 0;
const nextKey = () => "b" + keySeq++;
const wrap = (blocks: Block[]): Keyed[] => blocks.map((b) => ({ k: nextKey(), b }));

// The primary typing surface of a freshly-inserted block. A Lexical
// contenteditable, or the first genuine text input — never a radio/checkbox
// (quizlet answer selectors), file/hidden input (image upload), or the leading
// auxiliary <select> (heading level / list type / callout variant / column kind).
const FOCUS_PRIMARY_SELECTOR =
  '[contenteditable="true"], input:not([type="radio"]):not([type="checkbox"]):not([type="file"]):not([type="hidden"]), textarea';

export interface LessonEditorProps {
  /** Existing lesson markdown (or ""). Parsed once into the block model. */
  initialMd: string;
  /** Form-field mode: emit serialized markdown in a hidden input of this name. */
  name?: string;
  /** Controlled mode: called with serialized markdown on every edit. */
  onChange?: (md: string) => void;
  /** Force the "what gets stored" source drawer on (else dev-only). */
  showSource?: boolean;
  /** Threaded to blocks: enables image upload + youtube title autofill. */
  courseId?: string;
  lessonId?: string;
  /** Server-provided storage:// → signed-URL map for image previews. */
  resolveStorageImage?: (path: string) => string | null | undefined;
}

export function LessonEditor({
  initialMd,
  name,
  onChange,
  showSource,
  courseId,
  lessonId,
  resolveStorageImage,
}: LessonEditorProps): React.ReactElement {
  const [items, setItems] = useState<Keyed[]>(() => wrap(parse(initialMd)));
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropped, setDropped] = useState<string[]>([]);
  const focusKeyRef = useRef<string | null>(null);
  const wrapperRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const md = serialize(items.map((x) => x.b));
  const showDrawer = showSource || process.env.NODE_ENV === "development";

  const ctx: EditorCtx = {
    courseId,
    lessonId,
    resolveStorageImage,
    onDropped: (formats) => {
      // Advisory hint — replace with the latest report (see note in report).
      setDropped((prev) =>
        prev.length === formats.length && prev.every((f, i) => f === formats[i])
          ? prev
          : formats
      );
    },
  };

  function commit(next: Keyed[]) {
    setItems(next);
    onChange?.(serialize(next.map((x) => x.b)));
  }

  function setBlock(i: number, b: Block) {
    const next = [...items];
    next[i] = { ...next[i], b };
    commit(next);
  }

  function insertAt(i: number, make: () => Block) {
    const entry = { k: nextKey(), b: make() };
    const next = [...items.slice(0, i), entry, ...items.slice(i)];
    focusKeyRef.current = entry.k;
    commit(next);
  }

  function removeAt(i: number) {
    commit(items.filter((_, j) => j !== i));
  }

  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  }

  function handleDrop(target: number) {
    if (dragIndex === null || dragIndex === target) {
      setDragIndex(null);
      return;
    }
    const next = [...items];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(target, 0, moved);
    setDragIndex(null);
    commit(next);
  }

  // Focus a just-inserted block's PRIMARY text surface after render. Heading,
  // list, callout, and columns blocks lead with an auxiliary <select> (level/
  // type/variant) that precedes the real typing surface in DOM order — focusing
  // the first focusable descendant landed on that dropdown, silently dropping
  // the author's immediate keystrokes (and a space could re-fire a focused
  // "Add item" button, spawning duplicate empty items). So we target the
  // primary surface explicitly: the Lexical contenteditable or the first real
  // text input, never the auxiliary <select>.
  //
  // Text-ish blocks mount Lexical asynchronously (client mount gate), so the
  // contenteditable may not exist on the first frame — retry across a few
  // animation frames until the primary surface appears. Only after retries are
  // exhausted do we fall back to a <select> (so an early frame can't grab it),
  // which in practice never happens since every insertable block has a primary
  // text surface. Blocks whose primary is a synchronous input (table→first
  // header cell, youtube→URL, image→URL, quizlet→prompt) resolve on frame 1.
  function registerWrapper(key: string, el: HTMLDivElement | null) {
    if (el) wrapperRefs.current.set(key, el);
    else wrapperRefs.current.delete(key);
    if (el && focusKeyRef.current === key) {
      focusKeyRef.current = null;
      let tries = 0;
      const attempt = () => {
        const primary = el.querySelector<HTMLElement>(FOCUS_PRIMARY_SELECTOR);
        if (primary) {
          primary.focus();
          return;
        }
        if (++tries < 8) {
          requestAnimationFrame(attempt);
          return;
        }
        // Primary surface never materialized — fall back so focus still lands
        // somewhere authorable rather than nowhere.
        el.querySelector<HTMLElement>("select")?.focus();
      };
      requestAnimationFrame(attempt);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      {name && <input type="hidden" name={name} value={md} />}

      {items.length === 0 && (
        <InsertRow
          index={0}
          onInsert={insertAt}
          label="Add your first block"
          courseId={courseId}
        />
      )}

      {items.map((item, i) => (
        <div key={item.k} ref={(el) => registerWrapper(item.k, el)}>
          <BlockChrome
            index={i}
            total={items.length}
            block={item.b}
            onChange={(b) => setBlock(i, b)}
            ctx={ctx}
            isDragging={dragIndex === i}
            onDragStart={() => setDragIndex(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDrop(i)}
            onDragEnd={() => setDragIndex(null)}
            onMove={(dir) => move(i, dir)}
            onDelete={() => removeAt(i)}
            onSlashInsert={(make) => {
              // `/` in an empty text block: REPLACE the empty block with the
              // chosen one (fresh key) — nothing was typed into Lexical, so this
              // never fights the uncontrolled instance.
              const entry = { k: nextKey(), b: make() };
              focusKeyRef.current = entry.k;
              commit(items.map((x, j) => (j === i ? entry : x)));
            }}
          />
          <InsertRow index={i + 1} onInsert={insertAt} courseId={courseId} />
        </div>
      ))}

      {dropped.length > 0 && (
        <p className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          Some formatting can&apos;t be saved as markdown and will be dropped:{" "}
          {dropped.join(", ")}.
        </p>
      )}

      {showDrawer && <SourceDrawer md={md} />}
    </div>
  );
}

// --- per-block chrome: grip, drag, insert-between, ⋯ menu --------------------
function BlockChrome({
  index,
  total,
  block,
  onChange,
  ctx,
  isDragging,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onMove,
  onDelete,
  onSlashInsert,
}: {
  index: number;
  total: number;
  block: Block;
  onChange: (b: Block) => void;
  ctx: EditorCtx;
  isDragging: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  onSlashInsert: (make: () => Block) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);

  return (
    <div
      className={cn(
        "group relative flex items-start gap-1 rounded-md px-1 py-1 transition-colors hover:bg-muted/30",
        isDragging && "opacity-40"
      )}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {/* grip: draggable handle */}
      <div
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className="mt-1 shrink-0 cursor-grab text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
        aria-hidden
      >
        <GripVertical className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1">
        <BlockEditor
          block={block}
          onChange={onChange}
          ctx={ctx}
          onSlash={() => setSlashOpen(true)}
        />
      </div>

      {/* ⋯ menu: move up/down + delete */}
      <div className="relative shrink-0">
        <button
          type="button"
          aria-label="Block options"
          onClick={() => setMenuOpen((o) => !o)}
          className="mt-0.5 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-muted group-hover:opacity-100 aria-expanded:opacity-100"
          aria-expanded={menuOpen}
        >
          <MoreVertical className="h-4 w-4" />
        </button>
        {menuOpen && (
          <BlockOptionsMenu
            canUp={index > 0}
            canDown={index < total - 1}
            onMove={(d) => {
              onMove(d);
              setMenuOpen(false);
            }}
            onDelete={() => {
              onDelete();
              setMenuOpen(false);
            }}
            onClose={() => setMenuOpen(false)}
          />
        )}
      </div>

      {slashOpen && (
        <div className="absolute left-6 top-8">
          <InsertMenu
            onPick={(make) => {
              setSlashOpen(false);
              onSlashInsert(make);
            }}
            onClose={() => setSlashOpen(false)}
            courseId={ctx.courseId}
          />
        </div>
      )}
    </div>
  );
}

function BlockOptionsMenu({
  canUp,
  canDown,
  onMove,
  onDelete,
  onClose,
}: {
  canUp: boolean;
  canDown: boolean;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      className="absolute right-0 z-20 mt-1 w-40 rounded-lg border border-border bg-popover p-1 shadow-lg"
    >
      <MenuItem disabled={!canUp} onClick={() => onMove(-1)}>
        <ArrowUp className="h-4 w-4" /> Move up
      </MenuItem>
      <MenuItem disabled={!canDown} onClick={() => onMove(1)}>
        <ArrowDown className="h-4 w-4" /> Move down
      </MenuItem>
      <MenuItem destructive onClick={onDelete}>
        <Trash2 className="h-4 w-4" /> Delete
      </MenuItem>
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  disabled,
  destructive,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-30",
        destructive ? "text-destructive" : "text-foreground"
      )}
    >
      {children}
    </button>
  );
}

// --- insert-between row (＋) --------------------------------------------------
function InsertRow({
  index,
  onInsert,
  label,
  courseId,
}: {
  index: number;
  onInsert: (i: number, make: () => Block) => void;
  label?: string;
  courseId?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("relative flex items-center", label ? "py-2" : "h-2 group/insert")}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Insert block"
        className={cn(
          "flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted",
          label ? "border border-dashed border-border" : "opacity-0 group-hover/insert:opacity-100"
        )}
      >
        <Plus className="h-3.5 w-3.5" />
        {label ?? "Add block"}
      </button>
      {open && (
        <InsertMenu
          onPick={(make) => {
            setOpen(false);
            onInsert(index, make);
          }}
          onClose={() => setOpen(false)}
          courseId={courseId}
        />
      )}
    </div>
  );
}

// --- "what gets stored" dev drawer -------------------------------------------
function SourceDrawer({ md }: { md: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 rounded-md border border-dashed border-border">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted-foreground"
      >
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        What gets stored (dev)
      </button>
      {open && (
        <pre className="overflow-x-auto border-t border-border bg-muted/40 px-3 py-2 text-xs">
          <code>{md || "(empty)"}</code>
        </pre>
      )}
    </div>
  );
}

// --- block dispatcher --------------------------------------------------------
function BlockEditor({
  block,
  onChange,
  ctx,
  onSlash,
}: {
  block: Block;
  onChange: (b: Block) => void;
  ctx: EditorCtx;
  onSlash?: () => void;
}): React.ReactElement {
  switch (block.type) {
    case "p":
      return <TextBlock block={block} onChange={onChange} ctx={ctx} onSlash={onSlash} />;
    case "h1":
    case "h2":
    case "h3":
      return <HeadingBlock block={block} onChange={onChange} ctx={ctx} />;
    case "quote":
      return <QuoteBlock block={block} onChange={onChange} ctx={ctx} />;
    case "callout":
      return <CalloutBlock block={block} onChange={onChange} ctx={ctx} />;
    case "ul":
    case "ol":
      return <ListBlock block={block} onChange={onChange} ctx={ctx} />;
    case "table":
      return <TableBlock block={block} onChange={onChange} ctx={ctx} />;
    case "img":
      return <ImageBlock block={block} onChange={onChange} ctx={ctx} />;
    case "youtube":
      return <YouTubeBlock block={block} onChange={onChange} ctx={ctx} />;
    case "columns":
      return <ColumnsBlock block={block} onChange={onChange} ctx={ctx} />;
    case "quizlet":
      return <QuizletBlock block={block} onChange={onChange} ctx={ctx} />;
    case "hr":
      return <hr className="my-2 border-border" />;
    // Preservation-only blocks: never authored fresh, only produced by parse()
    // to guarantee losslessness. Show read-only source so an edit elsewhere
    // can't silently drop them; they re-serialize byte-faithfully.
    case "markdown":
    case "htmlEmbed":
    case "unknownDirective":
      return <PreservedBlock block={block} />;
  }
}

function PreservedBlock({ block }: { block: Block }): React.ReactElement {
  const source =
    block.type === "markdown"
      ? block.md
      : block.type === "htmlEmbed"
        ? block.code
        : block.type === "unknownDirective"
          ? block.raw
          : "";
  return (
    <div className="rounded-md border border-border bg-muted/30 p-2">
      <p className="mb-1 text-xs font-medium text-muted-foreground">
        Preserved content (advanced markdown — edit as source)
      </p>
      <pre className="overflow-x-auto text-xs">
        <code>{source}</code>
      </pre>
    </div>
  );
}
