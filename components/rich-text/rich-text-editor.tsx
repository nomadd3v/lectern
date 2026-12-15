"use client";

// Shared rich-text editor (see lib/rich-text.ts for how to adopt it on a new surface). Used by the
// private "My notes" panel and by discussion posts. Same Lexical library and conventions as
// components/editor/inline-editor.tsx (client-only mount gate, uncontrolled after mount, B/I
// toolbar buttons that mirror the active format), extended with underline, per-selection font
// size, bulleted and numbered lists and undo/redo. Cmd/Ctrl+B, I, U, Z and Shift+Z come from
// RichTextPlugin / HistoryPlugin.
//
// Storage: the editor document is serialized to JSON (body_json) and the plain text goes alongside
// it in body_md. Documents are never rendered as HTML (RichTextView builds React elements).
// Rows written before body_json existed have no document; they seed from their plain text.
// Output: onChange({json,text}) for autosave UIs, and/or `name` for a hidden input holding the JSON
// for plain <form> posts (the server re-sanitizes; never trust either value).

import { useEffect, useState } from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  ListItemNode,
  ListNode,
  $isListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from "@lexical/list";
import { $getSelectionStyleValueForProperty, $patchStyleText } from "@lexical/selection";
import { $getNearestNodeOfType } from "@lexical/utils";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
} from "lexical";
import { Bold, Italic, List, ListOrdered, Redo2, Underline, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { RICH_TEXT_SIZES as SIZES, isEditorDoc } from "@/lib/rich-text";

export type RichTextSnapshot = { json: string; text: string };

const THEME = {
  paragraph: "my-0",
  text: {
    bold: "font-semibold",
    italic: "italic",
    underline: "underline",
    underlineStrikethrough: "underline line-through",
    strikethrough: "line-through",
  },
  list: {
    ul: "my-1 list-disc pl-6",
    ol: "my-1 list-decimal pl-6",
    listitem: "",
    nested: { listitem: "list-none" },
  },
};

function TbBtn({
  label,
  onClick,
  active,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "focus-ring flex h-9 w-9 shrink-0 items-center justify-center rounded transition-colors disabled:opacity-40 disabled:hover:bg-transparent md:h-8 md:w-8",
        active
          ? "bg-primary text-primary-foreground shadow-sm ring-1 ring-primary hover:bg-primary/90"
          : "text-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

function Sep() {
  return <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-border" />;
}

function Toolbar({ label }: { label: string }) {
  const [editor] = useLexicalComposerContext();
  const [fmt, setFmt] = useState({ bold: false, italic: false, underline: false });
  const [size, setSize] = useState("");
  const [list, setList] = useState<"" | "bullet" | "number">("");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  useEffect(() => {
    const offUpdate = editor.registerUpdateListener(({ editorState }) => {
      editorState.read(() => {
        const sel = $getSelection();
        if (!$isRangeSelection(sel)) return;
        setFmt({
          bold: sel.hasFormat("bold"),
          italic: sel.hasFormat("italic"),
          underline: sel.hasFormat("underline"),
        });
        setSize($getSelectionStyleValueForProperty(sel, "font-size", ""));
        const parent = $getNearestNodeOfType(sel.anchor.getNode(), ListNode);
        setList(parent && $isListNode(parent) ? (parent.getListType() === "number" ? "number" : "bullet") : "");
      });
    });
    const offUndo = editor.registerCommand(
      CAN_UNDO_COMMAND,
      (v: boolean) => {
        setCanUndo(v);
        return false;
      },
      COMMAND_PRIORITY_LOW
    );
    const offRedo = editor.registerCommand(
      CAN_REDO_COMMAND,
      (v: boolean) => {
        setCanRedo(v);
        return false;
      },
      COMMAND_PRIORITY_LOW
    );
    return () => {
      offUpdate();
      offUndo();
      offRedo();
    };
  }, [editor]);

  function applySize(value: string) {
    editor.update(() => {
      const sel = $getSelection();
      if ($isRangeSelection(sel)) $patchStyleText(sel, { "font-size": value || null });
    });
    editor.focus();
  }

  function toggleList(kind: "bullet" | "number") {
    if (list === kind) editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    else editor.dispatchCommand(kind === "bullet" ? INSERT_UNORDERED_LIST_COMMAND : INSERT_ORDERED_LIST_COMMAND, undefined);
  }

  const sizeKey = SIZES.some((s) => s.value === size) ? size : "";

  return (
    <div
      role="toolbar"
      aria-label={label}
      className="flex flex-wrap items-center gap-0.5 rounded-t-lg border border-b-0 border-input bg-muted/40 p-1"
      // keep DOM focus (and the selection) in the editor while a button is pressed
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).tagName !== "SELECT") e.preventDefault();
      }}
    >
      <TbBtn label="Bold (Ctrl+B)" active={fmt.bold} onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold")}>
        <Bold className="h-4 w-4" />
      </TbBtn>
      <TbBtn label="Italic (Ctrl+I)" active={fmt.italic} onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "italic")}>
        <Italic className="h-4 w-4" />
      </TbBtn>
      <TbBtn label="Underline (Ctrl+U)" active={fmt.underline} onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "underline")}>
        <Underline className="h-4 w-4" />
      </TbBtn>
      <Sep />
      <select
        aria-label="Text size"
        value={sizeKey}
        onChange={(e) => applySize(e.target.value)}
        className="focus-ring h-9 shrink-0 rounded border border-input bg-card px-2 text-sm text-foreground md:h-8"
      >
        {SIZES.map((s) => (
          <option key={s.label} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <Sep />
      <TbBtn label="Bulleted list" active={list === "bullet"} onClick={() => toggleList("bullet")}>
        <List className="h-4 w-4" />
      </TbBtn>
      <TbBtn label="Numbered list" active={list === "number"} onClick={() => toggleList("number")}>
        <ListOrdered className="h-4 w-4" />
      </TbBtn>
      <Sep />
      <TbBtn label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}>
        <Undo2 className="h-4 w-4" />
      </TbBtn>
      <TbBtn label="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}>
        <Redo2 className="h-4 w-4" />
      </TbBtn>
    </div>
  );
}

const FIELD = "max-h-[32rem] overflow-y-auto rounded-b-lg border border-input bg-card px-3 py-2 text-sm leading-relaxed";

export function RichTextEditor({
  initialDoc = null,
  initialText = "",
  onChange,
  onBlur,
  name,
  id,
  ariaLabel = "Rich text",
  placeholder = "Write something…",
  minHeightClass = "min-h-36",
  namespace = "rich-text",
  maxJsonChars,
  maxTextChars,
}: {
  /** Stored editor document (body_json) or null for a legacy / empty value. */
  initialDoc?: unknown;
  /** Plain text (body_md): seeds the editor when there is no document. */
  initialText?: string;
  onChange?: (snapshot: RichTextSnapshot) => void;
  onBlur?: () => void;
  /** Name of a hidden input carrying the serialized document in a normal form post. */
  name?: string;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  /** Tailwind min-height class for the editing area. */
  minHeightClass?: string;
  namespace?: string;
  /** When set, an edit past these caps is not reported to onChange (the editor keeps it on screen). */
  maxJsonChars?: number;
  maxTextChars?: number;
}): React.ReactElement {
  const [seed] = useState(() => ({ doc: initialDoc, text: initialText }));
  const [json, setJson] = useState("");

  // Lexical's ContentEditable manages the DOM imperatively; mounting during hydration throws a
  // mismatch, so defer to an effect (same one-shot gate as components/editor/inline-editor.tsx).
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  if (!mounted) {
    return (
      <div>
        <div className="h-[2.75rem] rounded-t-lg border border-b-0 border-input bg-muted/40" />
        <div className={cn(FIELD, minHeightClass, "whitespace-pre-wrap")}>
          {seed.text || <span className="text-muted-foreground/50">{placeholder}</span>}
        </div>
      </div>
    );
  }

  const useDoc = isEditorDoc(seed.doc);

  return (
    <LexicalComposer
      initialConfig={{
        namespace,
        nodes: [ListNode, ListItemNode],
        theme: THEME,
        editorState: useDoc
          ? JSON.stringify(seed.doc)
          : () => {
              const root = $getRoot();
              const lines = seed.text.length ? seed.text.split("\n") : [""];
              for (const line of lines) {
                const p = $createParagraphNode();
                if (line) p.append($createTextNode(line));
                root.append(p);
              }
            },
        onError: (e) => {
          throw e;
        },
      }}
    >
      <Toolbar label={`${ariaLabel} formatting`} />
      <div className="relative" onBlur={onBlur}>
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              id={id}
              aria-label={ariaLabel}
              className={cn(FIELD, minHeightClass, "outline-none focus-visible:ring-2 focus-visible:ring-ring")}
            />
          }
          placeholder={
            <div className="pointer-events-none absolute left-3 top-2 select-none text-sm text-muted-foreground/50">
              {placeholder}
            </div>
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
      </div>
      <HistoryPlugin />
      <ListPlugin />
      {name && <input type="hidden" name={name} value={json} />}
      <OnChangePlugin
        ignoreSelectionChange
        onChange={(editorState) => {
          editorState.read(() => {
            const text = $getRoot().getTextContent().replace(/\n\n/g, "\n");
            const next = JSON.stringify(editorState.toJSON());
            setJson(next);
            if (!onChange) return;
            // Stay inside the caps: drop an edit that would exceed them (the editor keeps it on
            // screen; the last reported version stays stored).
            if (maxJsonChars !== undefined && next.length > maxJsonChars) return;
            if (maxTextChars !== undefined && text.length > maxTextChars) return;
            onChange({ json: next, text });
          });
        }}
      />
    </LexicalComposer>
  );
}
