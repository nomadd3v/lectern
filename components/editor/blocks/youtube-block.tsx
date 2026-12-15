"use client";

// YouTube block (P2.5). Paste a URL → validate with getYouTubeId → optionally
// autofill the title via fetchLinkMetadata (the existing staff-gated oEmbed
// lookup — needs a courseId) → render the real student YouTubeEmbed preview.
// Serialization only stores `url` (+ optional `title`); the embed src is rebuilt
// from the 11-char id at render (never stored).

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { getYouTubeId, YouTubeEmbed } from "@/components/markdown";
import { fetchLinkMetadata } from "@/lib/actions/metadata";
import type { Block } from "@/lib/editor/blocks";
import type { BlockEditorProps } from "@/components/editor/types";

type YouTubeBlock = Extract<Block, { type: "youtube" }>;

export function YouTubeBlock({
  block,
  onChange,
  ctx,
}: BlockEditorProps<YouTubeBlock>): React.ReactElement {
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const valid = getYouTubeId(block.url) !== null;

  function autofillTitle(url: string) {
    if (!ctx.courseId || getYouTubeId(url) === null) return;
    startTransition(async () => {
      const result = await fetchLinkMetadata({ courseId: ctx.courseId!, url });
      if (result.title) {
        onChange({ ...block, url, title: result.title });
        setNote(null);
      } else if (result.error) {
        setNote(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={block.url}
          onChange={(e) => onChange({ ...block, url: e.target.value })}
          onBlur={(e) => autofillTitle(e.target.value)}
          onPaste={(e) => {
            // Auto-fetch the title the moment a URL is pasted (the common path),
            // not only on blur / the manual button. Read the input value after
            // the paste lands so we autofill from the resulting URL. onBlur and
            // the "Fetch title" button remain as fallbacks.
            const el = e.currentTarget;
            requestAnimationFrame(() => autofillTitle(el.value));
          }}
          placeholder="Paste a YouTube URL"
          className="h-8 max-w-md text-sm"
        />
        {ctx.courseId && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!valid || pending}
            onClick={() => autofillTitle(block.url)}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Fetch title
          </Button>
        )}
      </div>
      {block.url && (
        <Input
          value={block.title ?? ""}
          onChange={(e) => onChange({ ...block, title: e.target.value })}
          placeholder="Video title (optional)"
          className="h-8 max-w-md text-sm"
        />
      )}
      {block.url &&
        (valid ? (
          <YouTubeEmbed url={block.url} />
        ) : (
          <p className="text-xs text-destructive">
            Not a recognized YouTube URL (watch, share, shorts, or embed link).
          </p>
        ))}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
