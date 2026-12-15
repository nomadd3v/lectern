"use client";

// Columns block (P2.5). Two slots side-by-side (stacks on mobile, mirroring the
// student grid in components/markdown.tsx). Each slot toggles text|image per the
// ColSlot union. Image slots reuse the same browser→Storage upload rails as the
// image block (no addFileAttachment) → `storage://` ref.

import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { InlineEditor } from "@/components/editor/inline-editor";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { materialPath, STORAGE_BUCKET } from "@/lib/storage-paths";
import type { Block, ColSlot } from "@/lib/editor/blocks";
import type { BlockEditorProps, EditorCtx } from "@/components/editor/types";
import { selectClass } from "@/components/editor/types";

type ColumnsBlock = Extract<Block, { type: "columns" }>;

export function ColumnsBlock({
  block,
  onChange,
  ctx,
}: BlockEditorProps<ColumnsBlock>): React.ReactElement {
  const setSlot = (which: "left" | "right", slot: ColSlot) =>
    onChange({ ...block, [which]: slot });

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <SlotEditor slot={block.left} onChange={(s) => setSlot("left", s)} ctx={ctx} />
      <SlotEditor slot={block.right} onChange={(s) => setSlot("right", s)} ctx={ctx} />
    </div>
  );
}

function SlotEditor({
  slot,
  onChange,
  ctx,
}: {
  slot: ColSlot;
  onChange: (s: ColSlot) => void;
  ctx: EditorCtx;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-2">
      <select
        aria-label="Column content"
        value={slot.kind}
        onChange={(e) =>
          onChange(
            e.target.value === "img"
              ? { kind: "img", alt: "", src: "" }
              : { kind: "text", md: "" }
          )
        }
        className={selectClass + " w-fit"}
      >
        <option value="text">Text</option>
        <option value="img">Image</option>
      </select>
      {slot.kind === "text" ? (
        <InlineEditor
          value={slot.md}
          onChange={(md) => onChange({ kind: "text", md })}
          onDropped={ctx.onDropped}
          placeholder="Column text…"
          className="text-sm text-foreground"
        />
      ) : (
        <SlotImage slot={slot} onChange={onChange} ctx={ctx} />
      )}
    </div>
  );
}

const MAX_BYTES = 50 * 1024 * 1024;

function SlotImage({
  slot,
  onChange,
  ctx,
}: {
  slot: Extract<ColSlot, { kind: "img" }>;
  onChange: (s: ColSlot) => void;
  ctx: EditorCtx;
}): React.ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canUpload = Boolean(ctx.courseId && ctx.lessonId);
  const resolved = slot.src.startsWith("storage://")
    ? ctx.resolveStorageImage?.(slot.src.slice("storage://".length))
    : slot.src;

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
      onChange({ ...slot, src: `storage://${path}` });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {resolved ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolved}
          alt={slot.alt}
          className="max-h-40 max-w-full rounded border border-border object-contain"
        />
      ) : (
        <div className="flex min-h-16 items-center justify-center rounded border border-dashed border-border bg-muted px-2 text-center text-xs text-muted-foreground">
          {slot.src ? "Image (preview unavailable here)" : "No image yet"}
        </div>
      )}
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
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        Upload
      </Button>
      <Input
        value={slot.src.startsWith("storage://") ? "" : slot.src}
        onChange={(e) => onChange({ ...slot, src: e.target.value })}
        placeholder="…or image URL"
        className="h-8 text-sm"
      />
      <Input
        value={slot.alt}
        onChange={(e) => onChange({ ...slot, alt: e.target.value })}
        placeholder="Alt text"
        className="h-8 text-sm"
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
