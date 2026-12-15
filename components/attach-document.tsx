// Component: attach document.
"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET, applicationDocPath } from "@/lib/storage-paths";
import { attachApplicationDocument } from "@/lib/actions/applications";

/**
 * Staff attaches a diploma/GED the applicant sent by email or in person.
 *
 * Upload goes browser → Storage into the APPLICANT's folder (policy 031 lets
 * staff write there), then a server action records the path on the application.
 * Same rails as the applicant's own upload — no new bucket, no new limits.
 * Attaching again supersedes; nothing is ever removed (ADR-002).
 */
export function AttachDocument({
  applicationId,
  applicantUserId,
  hasDocument,
}: {
  applicationId: string;
  applicantUserId: string;
  hasDocument: boolean;
}): React.ReactElement {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onPick(file: File | null): Promise<void> {
    if (!file) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const path = applicationDocPath(applicantUserId, file.name);
    const { error: upErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(path, file, { contentType: file.type || undefined });
    if (upErr) {
      setError(upErr.message);
      setBusy(false);
      return;
    }
    const result = await attachApplicationDocument({ applicationId, path });
    setBusy(false);
    if (result?.error) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.heic"
        className="hidden"
        onChange={(e) => void onPick(e.target.files?.[0] ?? null)}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        <Paperclip className="mr-1.5 h-4 w-4" />
        {busy ? "Uploading…" : hasDocument ? "Replace diploma/GED" : "Attach diploma/GED"}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
