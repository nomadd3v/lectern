// Component: file upload.
"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addFileAttachment } from "@/lib/actions/lessons";
import { createClient } from "@/lib/supabase/client";
import { materialPath, prettifyFilename, STORAGE_BUCKET } from "@/lib/storage-paths";

const MAX_BYTES = 50 * 1024 * 1024;

/**
 * Direct browser → Supabase Storage upload for lesson materials (Storage RLS
 * authorizes it), then a server action records the attachment row. File bytes
 * never transit the Next.js server.
 */
export function MaterialUpload({
  courseId,
  lessonId,
}: {
  courseId: string;
  lessonId: string;
}): React.ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  async function handleChange(
    e: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (file.size > MAX_BYTES) {
      setError("File is larger than 50 MB");
      return;
    }
    setBusy(true);
    try {
      const path = materialPath(courseId, lessonId, file.name);
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { contentType: file.type || undefined });
      if (uploadError) {
        setError(uploadError.message);
        return;
      }
      startTransition(async () => {
        const result = await addFileAttachment({
          courseId,
          lessonId,
          title: prettifyFilename(file.name),
          storagePath: path,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
        });
        if (result.error) setError(result.error);
      });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={handleChange}
      />
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Upload className="h-4 w-4" />
        )}
        Upload file
      </Button>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
