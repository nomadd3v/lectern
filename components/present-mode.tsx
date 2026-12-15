"use client";

// Present mode (a design note (not included)): one-click fullscreen
// slide view of a lesson. A pure VIEW over content_md — slides are computed
// with splitSlides (h1/h2 boundaries), each rendered through the SAME
// <Markdown> renderer the lesson page uses, so callouts, tables, images, and
// interactive quizlets behave identically. No new storage, no schema.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Presentation, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/markdown";
import { splitSlides } from "@/lib/editor/slides";

export function PresentButton({
  content,
  storageImageMap,
}: {
  content: string;
  /** Pre-resolved `storage://path` → signed URL map from the server page. */
  storageImageMap: Record<string, string>;
}): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  if (!content.trim()) return null;
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Presentation className="h-4 w-4" />
        Present
      </Button>
      {open && (
        <PresentOverlay
          content={content}
          storageImageMap={storageImageMap}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function PresentOverlay({
  content,
  storageImageMap,
  onClose,
}: {
  content: string;
  storageImageMap: Record<string, string>;
  onClose: () => void;
}): React.ReactElement {
  const slides = useMemo(() => splitSlides(content), [content]);
  const [at, setAt] = useState(0);

  const prev = useCallback(() => setAt((n) => Math.max(0, n - 1)), []);
  const next = useCallback(
    () => setAt((n) => Math.min(slides.length - 1, n + 1)),
    [slides.length]
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" || e.key === "PageUp") prev();
      else if (
        e.key === "ArrowRight" ||
        e.key === "PageDown" ||
        e.key === " " ||
        e.key === "Enter"
      ) {
        // Don't hijack keys while a quizlet button/input has focus.
        const tag = (document.activeElement?.tagName ?? "").toLowerCase();
        if ((e.key === " " || e.key === "Enter") && (tag === "button" || tag === "input" || tag === "textarea" || tag === "select")) return;
        e.preventDefault();
        next();
      }
    }
    window.addEventListener("keydown", onKey);
    // Lock body scroll while presenting.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, prev, next]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-card"
      role="dialog"
      aria-modal="true"
      aria-label="Lesson presentation"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <span className="text-xs text-muted-foreground">
          Slide {at + 1} of {slides.length}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          <X className="h-4 w-4" />
          Exit
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl items-center px-6 py-10">
          <div className="w-full text-lg [&_h1]:text-4xl [&_h2]:text-3xl [&_h3]:text-2xl">
            <Markdown resolveStorageImage={(path) => storageImageMap[path]}>
              {slides[at]}
            </Markdown>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-border px-4 py-2">
        <Button type="button" variant="ghost" size="sm" onClick={prev} disabled={at === 0}>
          <ChevronLeft className="h-4 w-4" />
          Back
        </Button>
        {/* Click-to-advance: the big footer target mirrors the arrow keys. */}
        <button
          type="button"
          className="flex-1 cursor-pointer self-stretch"
          aria-label="Next slide"
          onClick={next}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={next}
          disabled={at === slides.length - 1}
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
