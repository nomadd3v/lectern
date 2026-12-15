// Component: request documents.
"use client";

import { useState } from "react";
import { FileWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requestApplicationDocuments } from "@/lib/actions/applications";

/**
 * Review-time document chase (admissions only). The automatic email already
 * fired on submit if something was outstanding; this is for when a file IS
 * there but is the wrong document or an unreadable scan — hence the note,
 * which is the whole point of sending a second time.
 */
export function RequestDocuments({
  applicationId,
  missing,
}: {
  applicationId: string;
  missing: string[];
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);

  return (
    <div className="rounded-lg border border-border bg-secondary/50 p-4">
      <div className="flex items-start gap-3">
        <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="flex-1">
          <p className="font-medium">
            {missing.length > 0
              ? "Missing before enrollment"
              : "Documents on file"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {missing.length > 0 ? (
              <>
                {missing.join(", ")} — the applicant was emailed automatically
                when they applied. They can be reviewed and accepted now, but
                cannot be enrolled in classes until this arrives.
              </>
            ) : (
              <>
                Nothing outstanding. Send a request anyway if a file is the
                wrong document or is unreadable.
              </>
            )}
          </p>

          {sent ? (
            <p className="mt-3 text-sm font-medium text-success">
              Request sent.
            </p>
          ) : open ? (
            <form
              action={async (formData: FormData) => {
                await requestApplicationDocuments(formData);
                setSent(true);
              }}
              className="mt-3 flex flex-col gap-2"
            >
              <input type="hidden" name="applicationId" value={applicationId} />
              <label htmlFor="note" className="text-sm font-medium">
                Note to the applicant{" "}
                <span className="font-normal text-muted-foreground">
                  (optional — e.g. &ldquo;the photo of your diploma is cut
                  off&rdquo;)
                </span>
              </label>
              <textarea
                id="note"
                name="note"
                rows={2}
                maxLength={500}
                className="rounded-md border border-input bg-card px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <Button type="submit" size="sm">
                  Send request
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              className="mt-3"
              onClick={() => setOpen(true)}
            >
              Request documents
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
