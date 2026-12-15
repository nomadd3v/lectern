"use client";

// Image block (P2.5). REUSES the browser→Storage upload rails
// (components/file-upload.tsx: createClient().storage.upload + materialPath +
// STORAGE_BUCKET) but deliberately does NOT call addFileAttachment — an inline
// image is a `storage://` ref inside the lesson body, not a lesson_attachments
// row. The uploaded object's path becomes `src = "storage://" + path`.
//
// Preview: if the page supplied resolveStorageImage (signed URL), show it; else
// render the same dashed placeholder the student renderer shows for an
// unresolved storage ref (components/markdown.tsx img component).

import { useRef, useState } from "react";
import { ImageIcon, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { materialPath, STORAGE_BUCKET } from "@/lib/storage-paths";
import type { Block } from "@/lib/editor/blocks";
import type { BlockEditorProps } from "@/components/editor/types";

type ImageBlock = Extract<Block, { type: "img" }>;
const MAX_BYTES = 50 * 1024 * 1024;

export function ImageBlock({
  block,
  onChange,
  ctx,
}: BlockEditorProps<ImageBlock>): React.ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canUpload = Boolean(ctx.courseId && ctx.lessonId);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !ctx.courseId || !ctx.lessonId) return;
    setError(null);
    if (file.size > MAX_BYTES) {
      setError("File is larger than 50 MB");
      return;
    }
    setBusy(true);
    try {
      const path = materialPath(ctx.courseId, ctx.lessonId, file.name);
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { contentType: file.type || undefined });
      if (uploadError) {
        setError(uploadError.message);
        return;
      }
      onChange({
        ...block,
        src: `storage://${path}`,
        alt: block.alt || file.name.replace(/\.[^.]+$/, ""),
      });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const preview = renderPreview(block, ctx);

  return (
    <div className="flex flex-col gap-2">
      {preview}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFile}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || !canUpload}
          onClick={() => inputRef.current?.click()}
          title={canUpload ? undefined : "Upload available once the lesson is saved"}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          Upload image
        </Button>
        <Input
          value={block.src.startsWith("storage://") ? "" : block.src}
          onChange={(e) => onChange({ ...block, src: e.target.value })}
          placeholder="…or paste an image URL"
          className="h-8 max-w-xs text-sm"
        />
      </div>
      <Input
        value={block.alt}
        onChange={(e) => onChange({ ...block, alt: e.target.value })}
        placeholder="Alt text (describe the image for screen readers)"
        className="h-8 max-w-md text-sm"
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

function renderPreview(block: ImageBlock, ctx: EditorCtxLike): React.ReactElement {
  const isStorage = block.src.startsWith("storage://");
  const resolved = isStorage
    ? ctx.resolveStorageImage?.(block.src.slice("storage://".length))
    : block.src;

  if (resolved) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={resolved}
        alt={block.alt}
        className="max-h-64 max-w-full rounded-lg border border-border object-contain"
      />
    );
  }
  return (
    <div className="flex min-h-24 items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted px-4 text-center text-xs text-muted-foreground">
      <ImageIcon className="h-4 w-4" />
      {block.src
        ? block.alt
          ? `Image: ${block.alt} (preview unavailable here)`
          : "Image (preview unavailable here)"
        : "No image yet — upload or paste a URL"}
    </div>
  );
}

type EditorCtxLike = { resolveStorageImage?: (p: string) => string | null | undefined };
