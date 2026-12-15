// Component: self document upload.
"use client";

import { useRef, useState } from "react";
import { CheckCircle2, Loader2, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STORAGE_BUCKET, applicationDocPath } from "@/lib/storage-paths";
import { createClient } from "@/lib/supabase/client";
import { uploadOwnApplicationDocument } from "@/lib/actions/applications";

/**
 * Lets an applicant/accepted student upload a document they still owe (the
 * diploma-needed email links here). Browser → Storage under their own uid
 * prefix, then a server action records the path. Kept separate from the big
 * application form: this is a one-file follow-up, not a re-application.
 */
export function SelfDocumentUpload({
  userId,
  kind = "diploma",
  label = "your diploma or GED",
}: {
  userId: string;
  kind?: "diploma" | "transcript";
  label?: string;
}): React.ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    if (!file) {
      setError("Choose a file first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const path = applicationDocPath(userId, file.name);
      const { error: upErr } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { contentType: file.type || undefined });
      if (upErr) {
        console.error("document upload failed", upErr);
        setError("Upload failed. Please try again.");
        return;
      }
      const result = await uploadOwnApplicationDocument({ kind, path });
      if (result?.error) {
        setError(result.error);
        return;
      }
      setDone(true);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="mt-6 flex items-center justify-center gap-2 rounded-md border border-success/40 bg-success/10 p-4 text-sm">
        <CheckCircle2 className="h-5 w-5 text-success" />
        <span>Got it — thank you. Admissions can see your document now.</span>
      </div>
    );
  }

  return (
    <div className="mt-6 rounded-md border border-border p-4 text-left">
      <p className="text-sm font-medium">Upload {label}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        PDF or a clear photo is fine.
      </p>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf,.doc,.docx"
        className="hidden"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setError(null);
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
        >
          <Paperclip className="h-4 w-4" /> {file ? "Choose a different file" : "Choose file"}
        </Button>
        {file && (
          <Button type="button" size="sm" onClick={submit} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Upload
          </Button>
        )}
      </div>
      {file && <p className="mt-2 text-xs text-muted-foreground">Selected: {file.name}</p>}
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}
