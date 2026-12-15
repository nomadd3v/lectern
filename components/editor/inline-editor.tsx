"use client";

// Authoring-v2 · inline typing surface (P2.4 — the hybrid's Lexical layer).
// ---------------------------------------------------------------------------
// A minimal Lexical instance (RichText + History + Link) that reads and writes
// inline markdown via components/editor/inline-md.ts. Used inside every text-ish
// block (p, headings, quote, callout body, column text, list items). Blocks
// stay app-owned React components; ONLY this inline content is Lexical.
//
// Contract: uncontrolled after mount. `value` seeds the editorState exactly once
// (per the parent's STABLE per-block key — see lesson-editor.tsx); `onChange`
// emits inline markdown on every edit. Never reset editorState from `value`
// after mount — that fights Lexical and loops. A stable key per block is what
// guarantees the instance is never reused for different content.
//
// `singleLine` (headings, list items): Enter is intercepted so no `\n` can enter
// the field. This is a ROUND-TRIP CORRECTNESS requirement, not just UX — a
// heading md with a newline re-parses as heading+paragraph (1 block → 2), and a
// list item with a newline demotes the whole list to a raw markdown block
// (parse.ts isSimpleList). Multi-line surfaces (p/quote/callout/column-text)
// leave Enter alone; serializeInline joins paragraphs with a single `\n`.

import { useEffect, useRef, useState } from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LinkNode, $isLinkNode, TOGGLE_LINK_COMMAND } from "@lexical/link";
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  KEY_DOWN_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_MODIFIER_COMMAND,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  type LexicalNode,
} from "lexical";
import { Bold, Italic, Link2, Check, Unlink } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  seedEditorState,
  serializeInline,
  inlineToPlainText,
} from "./inline-md";

// Format classNames shared by the seeded editorState and live typing. Underline/
// strikethrough are shown so a paste's formatting is visible, even though they
// are DROPPED on serialize (surfaced by the parent's dropped-format hint).
const THEME = {
  text: {
    bold: "font-semibold",
    italic: "italic",
    underline: "underline",
    strikethrough: "line-through",
    code: "rounded bg-muted px-1 font-mono text-[0.85em]",
  },
  link: "text-primary underline underline-offset-2",
};

// ---- slim toolbar (B / I / link), shown while the field has focus -----------
// The B/I buttons reflect the ACTIVE format at the caret (see the bold-boundary
// note below), tracked via registerUpdateListener so the state also refreshes on
// keyboard (Shift+Arrow) selection changes, not just pointer selections. The
// link control is a small inline popover (input + Set/Remove), not window.prompt.
function ToolbarPlugin({ singleLine }: { singleLine: boolean }) {
  const [editor] = useLexicalComposerContext();
  const [show, setShow] = useState(false);
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [hasLink, setHasLink] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const linkInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return editor.registerRootListener((root, prev) => {
      if (prev) prev.removeEventListener("focusin", onFocus);
      if (prev) prev.removeEventListener("focusout", onBlur);
      if (root) root.addEventListener("focusin", onFocus);
      if (root) root.addEventListener("focusout", onBlur);
    });
    function onFocus() {
      setShow(true);
    }
    function onBlur() {
      setShow(false);
    }
  }, [editor]);

  // Track the active format + link state at the caret. Runs on every editor
  // update (typing, clicks, AND keyboard selection moves), so the Bold/Italic
  // buttons always mirror what a keystroke would produce — the crux of the
  // bold-boundary semantics documented below: when the caret sits at the end of
  // a bold run (nothing after it) Lexical keeps the format armed, and here that
  // shows as an active Bold button so the author can see bold is still on.
  useEffect(() => {
    return editor.registerUpdateListener(({ editorState }) => {
      editorState.read(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return;
        setIsBold(selection.hasFormat("bold"));
        setIsItalic(selection.hasFormat("italic"));
        setHasLink($linkUrlAtSelection() !== null);
      });
    });
  }, [editor]);

  // Cmd/Ctrl+K → open the link popover. Cmd+B / Cmd+I are bound by RichTextPlugin.
  useEffect(() => {
    return editor.registerCommand(
      KEY_MODIFIER_COMMAND,
      (event: KeyboardEvent) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
          event.preventDefault();
          openLinkPopover();
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_LOW
    );
    // openLinkPopover is stable enough for this one-shot binding; re-reading the
    // selection happens inside it at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  function openLinkPopover() {
    let url = "";
    editor.getEditorState().read(() => {
      url = $linkUrlAtSelection() ?? "";
    });
    setLinkUrl(url);
    setLinkOpen(true);
    // focus the input on the next frame (after it mounts)
    requestAnimationFrame(() => linkInputRef.current?.focus());
  }

  function applyLink() {
    const url = linkUrl.trim();
    editor.dispatchCommand(TOGGLE_LINK_COMMAND, url === "" ? null : url);
    setLinkOpen(false);
  }

  function removeLink() {
    editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
    setLinkOpen(false);
  }

  // Keep the toolbar mounted while the popover is open even though moving DOM
  // focus into its input fires the root's focusout (which clears `show`).
  if (!show && !linkOpen) return null;

  return (
    <div
      className="absolute -top-9 left-0 z-10 flex items-center gap-0.5 rounded-md border border-border bg-popover p-0.5 shadow-md"
      // keep DOM focus in the editor so focusout doesn't fire before a click
      onMouseDown={(e) => e.preventDefault()}
    >
      {linkOpen ? (
        <div className="flex items-center gap-1">
          <input
            ref={linkInputRef}
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setLinkOpen(false);
              }
            }}
            placeholder="https://…"
            aria-label="Link URL"
            className="h-7 w-48 rounded border border-input bg-card px-2 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <TbBtn label="Set link" onClick={applyLink}>
            <Check className="h-3.5 w-3.5" />
          </TbBtn>
          {hasLink && (
            <TbBtn label="Remove link" onClick={removeLink}>
              <Unlink className="h-3.5 w-3.5" />
            </TbBtn>
          )}
        </div>
      ) : (
        <>
          <TbBtn
            label="Bold"
            active={isBold}
            onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold")}
          >
            <Bold className="h-3.5 w-3.5" />
          </TbBtn>
          <TbBtn
            label="Italic"
            active={isItalic}
            onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "italic")}
          >
            <Italic className="h-3.5 w-3.5" />
          </TbBtn>
          {!singleLine && (
            <TbBtn label="Link (⌘K)" active={hasLink} onClick={openLinkPopover}>
              <Link2 className="h-3.5 w-3.5" />
            </TbBtn>
          )}
        </>
      )}
    </div>
  );
}

// Walk from the selection anchor up through its parents to find an enclosing
// LinkNode, returning its URL (or null). Avoids an extra @lexical/utils import.
// MUST be called inside an editorState.read().
function $linkUrlAtSelection(): string | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  let node: LexicalNode | null = selection.anchor.getNode();
  while (node) {
    if ($isLinkNode(node)) return node.getURL();
    node = node.getParent();
  }
  return null;
}

function TbBtn({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded hover:bg-muted",
        active ? "bg-muted text-primary" : "text-foreground"
      )}
    >
      {children}
    </button>
  );
}

// ---- bold-boundary (format-continuation) semantics --------------------------
// CHOSEN BEHAVIOR (P2-matrix finding #3), verified against Lexical 0.48:
//
//   1. Caret EXITS a formatted run INTO an existing UNFORMATTED text node
//      (e.g. "**AB**cd", ArrowRight past the boundary, type): the new text
//      follows the destination node's formatting — it types UNFORMATTED. This
//      is correct and is Lexical's native behavior; we do not touch it.
//
//   2. Caret sits at the very END of a formatted run with NOTHING after it
//      (e.g. "**AB**", caret after B, keep typing): the format stays armed and
//      the new text continues bold. We deliberately KEEP this — it matches
//      Google Docs / Word (you finish a bold phrase by toggling bold off, not
//      by the format silently dropping). The risk with "keep" is the user not
//      realizing bold is still on, so the mitigation is the toolbar: the Bold/
//      Italic buttons above reflect the ACTIVE format at the caret (see the
//      registerUpdateListener in ToolbarPlugin), so "still bold" is always
//      visible and one click away from off.
//
// Net: nothing to fix in the editor's format logic; the fix is making the
// active-format state legible in the toolbar.

// ---- single-line guard: swallow Enter so no newline can enter the field -----
function SingleLinePlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    return editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event: KeyboardEvent | null) => {
        event?.preventDefault();
        return true; // handled — block the default newline insertion
      },
      COMMAND_PRIORITY_HIGH
    );
  }, [editor]);
  return null;
}

// ---- `/` command: on `/` in an EMPTY editor, open the block insert menu -----
// Handled via Lexical's own KEY_DOWN_COMMAND (returning true reliably suppresses
// the character insertion — a bubble-phase DOM handler does not). Only fires
// when the field is empty, matching the "empty text block" spec.
function SlashPlugin({ onSlash }: { onSlash: () => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    return editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event: KeyboardEvent) => {
        if (event.key !== "/") return false;
        const empty = editor
          .getEditorState()
          .read(() => $getRoot().getTextContent() === "");
        if (!empty) return false;
        event.preventDefault();
        onSlash();
        return true; // handled — no `/` is inserted
      },
      COMMAND_PRIORITY_HIGH
    );
  }, [editor, onSlash]);
  return null;
}

export interface InlineEditorProps {
  /** Inline markdown. Seeds the editor ONCE at mount; not re-read after. */
  value: string;
  onChange: (md: string) => void;
  /** Reports formats markdown can't carry (underline/strikethrough/code). */
  onDropped?: (formats: string[]) => void;
  /** Enter is blocked (headings, list items) — see round-trip note above. */
  singleLine?: boolean;
  /** If set, typing `/` in an EMPTY field opens the block insert menu instead
   *  of inserting the character (used by empty text blocks). */
  onSlash?: () => void;
  placeholder?: string;
  className?: string;
}

export function InlineEditor({
  value,
  onChange,
  onDropped,
  singleLine = false,
  onSlash,
  placeholder = "Type here…",
  className,
}: InlineEditorProps): React.ReactElement {
  const [initial] = useState(() => value);

  // Client-only mount gate. Lexical's ContentEditable manages the editable DOM
  // imperatively, so mounting during hydration throws a React hydration
  // mismatch (spike finding). Defer to an effect; the placeholder is the
  // plain-text projection so there is no flash / layout jump.
  const [mounted, setMounted] = useState(false);
  // Intentional one-shot SSR mount gate (the set-state-in-effect the rule warns
  // about, used deliberately to flip to client-rendered Lexical after hydration).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  if (!mounted) {
    return (
      <div className={cn("whitespace-pre-wrap outline-none", className)}>
        {inlineToPlainText(initial) || (
          <span className="text-muted-foreground/50">{placeholder}</span>
        )}
      </div>
    );
  }

  return (
    <div className="relative">
      <LexicalComposer
        initialConfig={{
          namespace: "lms-inline",
          nodes: [LinkNode], // REQUIRED or link creation throws
          editorState: seedEditorState(initial, !singleLine),
          theme: THEME,
          onError: (e) => {
            throw e;
          },
        }}
      >
        <ToolbarPlugin singleLine={singleLine} />
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              className={cn(
                "whitespace-pre-wrap outline-none",
                className
              )}
              aria-placeholder={placeholder}
              placeholder={
                <div className="pointer-events-none absolute left-0 top-0 select-none text-muted-foreground/50">
                  {placeholder}
                </div>
              }
            />
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        <HistoryPlugin />
        <LinkPlugin />
        {singleLine && <SingleLinePlugin />}
        {onSlash && <SlashPlugin onSlash={onSlash} />}
        <OnChangePlugin
          onChange={(editorState) => {
            editorState.read(() => {
              const { md, dropped } = serializeInline();
              // singleLine fields must never carry a newline (a multi-line PASTE
              // would otherwise reintroduce one that KEY_ENTER can't catch — and
              // a `\n` in a heading/list-item breaks the P2.2 round-trip law).
              onChange(singleLine ? md.replace(/\s*\n\s*/g, " ").trim() : md);
              onDropped?.(dropped);
            });
          }}
        />
      </LexicalComposer>
    </div>
  );
}
