// Component: managed content editor.
"use client";

import {
  useCallback,
  useEffect,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  chatEditManagedContent,
  rollbackManagedContent,
  saveManagedContent,
} from "@/lib/actions/managed-content";
import type { FormState } from "@/lib/actions/auth";
import type { ManagedPageVersionSummary } from "@/lib/managed-content/data";
import type { SlotManifest } from "@/lib/managed-content/types";
import { formatDateTime } from "@/lib/utils";

/**
 * Client overlay for managed-content edit mode. The editable spans are
 * server-rendered by <ManagedContent> (marked `data-mc`), so this component
 * reaches into the live DOM to wire click-to-edit, then stages diffs in React
 * state and submits them through the domain server actions. Save/restore run in
 * a transition (the React 19 idiom for calling an async action and reacting to
 * its resolved value without a completion-detection effect) so we can clear the
 * staging map and `router.refresh()` only on success. It owns no server-rendered
 * markup of its own beyond the fixed bar, history panel, and a scoped <style>.
 */
export function ManagedContentEditor({
  slug,
  path,
  manifest,
  versions,
  aiSimulated,
}: {
  slug: string;
  path: string;
  manifest: SlotManifest;
  versions: ManagedPageVersionSummary[];
  aiSimulated: boolean;
}): React.ReactElement {
  const router = useRouter();
  const [staged, setStaged] = useState<Record<string, string>>({});
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Slots actually marked in the DOM — conditional strings register in the
  // manifest but only render in one branch, so this, not manifest.length, is
  // the honest "editable here" count (the /about 5-vs-3 confusion).
  const [markedCount, setMarkedCount] = useState<number | null>(null);
  const [chatMsg, setChatMsg] = useState("");
  const [chatReply, setChatReply] = useState<string | null>(null);

  const stagedCount = Object.keys(staged).length;
  const editableHere = markedCount ?? manifest.length;

  const runAction = useCallback(
    (action: () => Promise<FormState>) => {
      startTransition(async () => {
        const res = await action();
        if (res?.error) {
          setError(res.error);
          return;
        }
        setError(null);
        setStaged({});
        router.refresh();
      });
    },
    [router]
  );

  const onSave = useCallback(() => {
    const fd = new FormData();
    fd.set("slug", slug);
    fd.set("path", path);
    fd.set("changes", JSON.stringify(staged));
    runAction(() => saveManagedContent(null, fd));
  }, [slug, path, staged, runAction]);

  const onRestore = useCallback(
    (versionId: string) => {
      const fd = new FormData();
      fd.set("slug", slug);
      fd.set("path", path);
      fd.set("versionId", versionId);
      runAction(() => rollbackManagedContent(null, fd));
    },
    [slug, path, runAction]
  );

  const stageChange = useCallback((id: string, original: string, next: string) => {
    setStaged((prev) => {
      const copy = { ...prev };
      if (next === original) delete copy[id];
      else copy[id] = next;
      return copy;
    });
  }, []);

  // Wire click-to-edit onto every server-rendered [data-mc] span.
  useEffect(() => {
    const spans = Array.from(
      document.querySelectorAll<HTMLElement>("[data-mc]")
    );

    const onClick = (e: Event): void => {
      const el = e.currentTarget as HTMLElement;
      if (el.getAttribute("contenteditable") === "true") return;
      el.setAttribute("contenteditable", "true");
      el.focus();
      // Place caret at end.
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    };

    const onKeyDown = (e: Event): void => {
      const el = e.currentTarget as HTMLElement;
      const ke = e as KeyboardEvent;
      if (ke.key === "Escape") {
        ke.preventDefault();
        el.textContent = el.getAttribute("data-mc-original") ?? el.textContent;
        el.blur();
      } else if (ke.key === "Enter") {
        ke.preventDefault();
        el.blur();
      }
    };

    const onBlur = (e: Event): void => {
      const el = e.currentTarget as HTMLElement;
      el.setAttribute("contenteditable", "false");
      const id = el.getAttribute("data-mc") ?? "";
      const original = el.getAttribute("data-mc-original") ?? "";
      stageChange(id, original, (el.textContent ?? "").trim());
    };

    // DOM measurement, deferred a frame so the effect itself doesn't set
    // state synchronously (react-hooks/set-state-in-effect).
    const raf = requestAnimationFrame(() => setMarkedCount(spans.length));
    for (const el of spans) {
      el.addEventListener("click", onClick);
      el.addEventListener("keydown", onKeyDown);
      el.addEventListener("blur", onBlur);
    }
    return () => {
      cancelAnimationFrame(raf);
      for (const el of spans) {
        el.removeEventListener("click", onClick);
        el.removeEventListener("keydown", onKeyDown);
        el.removeEventListener("blur", onBlur);
      }
    };
  }, [stageChange]);

  const discard = useCallback(() => {
    for (const el of Array.from(
      document.querySelectorAll<HTMLElement>("[data-mc]")
    )) {
      el.textContent = el.getAttribute("data-mc-original") ?? el.textContent;
    }
    setStaged({});
  }, []);

  const onChat = useCallback(() => {
    const message = chatMsg.trim();
    if (!message) return;
    const fd = new FormData();
    fd.set("slug", slug);
    fd.set("path", path);
    fd.set("message", message);
    startTransition(async () => {
      const res = await chatEditManagedContent(null, fd);
      if (res?.error) {
        setError(res.error);
        setChatReply(null);
        return;
      }
      setError(null);
      setChatReply(res?.reply ?? null);
      setChatMsg("");
      if ((res?.applied ?? 0) > 0) {
        // The AI's validated changes are saved server-side; drop local staging
        // and re-render from the new HEAD.
        setStaged({});
        router.refresh();
      }
    });
  }, [chatMsg, slug, path, router]);

  return (
    <>
      <style>{`
        [data-mc]{outline:1px dashed rgba(217,119,6,.45);outline-offset:2px;border-radius:2px;cursor:text;transition:outline-color .12s,background-color .12s}
        [data-mc]:hover{outline-color:rgba(217,119,6,.9);background:rgba(217,119,6,.06)}
        [data-mc][contenteditable="true"]{outline:2px solid rgba(217,119,6,.95);background:rgba(217,119,6,.10)}
      `}</style>

      {showHistory && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card p-4 text-card-foreground shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold">Version history</span>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Close
            </button>
          </div>
          {versions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No saved versions yet.
            </p>
          ) : (
            <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
              {versions.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-border px-2 py-1.5"
                >
                  <span className="min-w-0 flex-1 truncate text-xs">
                    {v.note || "Edit"}
                    <span className="block text-muted-foreground">
                      {formatDateTime(v.created_at)}
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => onRestore(v.id)}
                  >
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-card/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,.08)] backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium">
              Editing page copy
              <span className="ml-2 text-muted-foreground">
                {stagedCount === 0
                  ? `— ${editableHere} editable text${editableHere === 1 ? "" : "s"} on this view; click any highlighted text`
                  : `— ${stagedCount} change${stagedCount === 1 ? "" : "s"} staged`}
              </span>
            </span>
            {error && (
              <span className="text-sm text-destructive" role="alert">
                {error}
              </span>
            )}
            <div className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowHistory((v) => !v)}
              >
                History
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={discard}
                disabled={stagedCount === 0 || pending}
              >
                Discard
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={onSave}
                disabled={stagedCount === 0 || pending}
              >
                {pending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={chatMsg}
              onChange={(e) => setChatMsg(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onChat();
                }
              }}
              placeholder={
                aiSimulated
                  ? 'Ask the AI (simulated) — e.g. change "Seminary materials" to "Course library"'
                  : 'Ask the AI — e.g. "make the welcome line warmer" or "fix the typo in the heading"'
              }
              className="h-8 max-w-xl flex-1 text-sm"
              disabled={pending}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onChat}
              disabled={pending || chatMsg.trim().length === 0}
            >
              {pending ? "Working…" : "Ask AI"}
            </Button>
            {chatReply && (
              <span className="text-xs text-muted-foreground" role="status">
                {chatReply}
              </span>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
