// Component: submission form.
"use client";

import { useRef, useState } from "react";
import { FileText, Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { submitAssignment } from "@/lib/actions/assignments";
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET, submissionPath } from "@/lib/storage-paths";

const MAX_BYTES = 50 * 1024 * 1024;

/**
 * Student submission form: optional file uploads browser→Storage first, then
 * the server action records the submission row (RLS blocks edits once graded).
 */
export function SubmissionForm({
  courseId,
  assignmentId,
  studentId,
  defaultText,
  hasExisting,
}: {
  courseId: string;
  assignmentId: string;
  studentId: string;
  defaultText: string;
  hasExisting: boolean;
}): React.ReactElement {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(defaultText);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setSaved(false);
    if (file && file.size > MAX_BYTES) {
      setError("File is larger than 50 MB");
      return;
    }
    setBusy(true);
    try {
      let filePath = "";
      if (file) {
        const path = submissionPath(courseId, assignmentId, studentId, file.name);
        const supabase = createClient();
        const { error: uploadError } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(path, file, { contentType: file.type || undefined });
        if (uploadError) {
          setError(uploadError.message);
          return;
        }
        filePath = path;
      }
      const result = await submitAssignment({
        courseId,
        assignmentId,
        bodyText: text,
        filePath,
      });
      if (result.error) {
        setError(result.error);
      } else {
        setSaved(true);
        setFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label
          htmlFor={`sub-text-${assignmentId}`}
          className="flex items-baseline justify-between gap-3 text-[13.5px] font-semibold text-foreground-soft"
        >
          Written response
          <span className="text-xs font-normal text-muted-foreground">
            Optional if you attach a file
          </span>
        </label>
        <Textarea
          id={`sub-text-${assignmentId}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          placeholder="Write or paste your response…"
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-[13.5px] font-semibold text-foreground-soft">
          Attachment
        </span>
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary-soft/60 px-4 py-3 text-sm">
            <Paperclip className="h-4 w-4 shrink-0 text-primary-ink" />
            <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => fileInputRef.current?.click()}
            >
              Change
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Remove file"
              onClick={() => {
                setFile(null);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="focus-ring flex flex-col items-center gap-1 rounded-xl border border-dashed border-border-strong bg-muted/40 px-4 py-5 text-center transition-colors hover:border-primary/50 hover:bg-primary-soft/40"
          >
            <FileText className="h-5 w-5 text-primary-ink" />
            <span className="text-sm font-semibold">
              Attach a file{" "}
              <span className="text-primary-ink underline underline-offset-4">browse</span>
            </span>
            <span className="text-xs text-muted-foreground">
              PDF, Word or image · up to 50 MB
            </span>
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-success-ink">
          Submission saved. You can revise it until it&apos;s graded.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="max-w-[36ch] text-xs text-muted-foreground">
          Late submissions are accepted; your instructor sees the timestamp.
        </p>
        <Button type="submit" size="lg" disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {hasExisting ? "Update submission" : "Submit assignment"}
        </Button>
      </div>
    </form>
  );
}
