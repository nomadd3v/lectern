// Component: resource upload.
"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addResourceFile } from "@/lib/actions/resources";
import { addSeminaryResourceFile } from "@/lib/actions/seminary";
import { createClient } from "@/lib/supabase/client";
import {
  prettifyFilename,
  resourcePath,
  seminaryResourcePath,
  STORAGE_BUCKET,
} from "@/lib/storage-paths";

const MAX_BYTES = 50 * 1024 * 1024;

/**
 * Direct browser → Supabase Storage upload (Storage RLS authorizes it), then
 * a server action records the resource row. Title defaults to the filename;
 * author is optional textbook metadata. Without a courseId the upload goes to
 * the seminary-wide library (ADR-010) instead of a course.
 */
export function ResourceUpload({
  courseId,
}: {
  courseId?: string;
}): React.ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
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
      const path = courseId
        ? resourcePath(courseId, file.name)
        : seminaryResourcePath(file.name);
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { contentType: file.type || undefined });
      if (uploadError) {
        setError(uploadError.message);
        return;
      }
      startTransition(async () => {
        const meta = {
          title: title.trim() || prettifyFilename(file.name),
          author: author.trim(),
          storagePath: path,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
        };
        const result = courseId
          ? await addResourceFile({ courseId, ...meta })
          : await addSeminaryResourceFile(meta);
        if (result.error) setError(result.error);
        else {
          setTitle("");
          setAuthor("");
        }
      });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Input
        placeholder="Title (defaults to filename)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <Input
        placeholder="Author (optional)"
        value={author}
        onChange={(e) => setAuthor(e.target.value)}
      />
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
