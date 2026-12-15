// Component: preview banner.
import Link from "next/link";
import { Eye } from "lucide-react";
import { APPLY_PREVIEW_STATES, type ApplyPreviewState } from "@/lib/preview";

const LABELS: Record<ApplyPreviewState, string> = {
  entry: "First visit",
  sent: "Link sent",
  form: "The application",
  submitted: "After submitting",
  accepted: "Accepted",
  rejected: "Not accepted",
};

/**
 * Marks a page as an admin preview and offers the other states. Deliberately
 * loud: staff must never mistake a previewed branch for their own account's
 * real state (ADR-019).
 */
export function PreviewBanner({
  active,
  path,
}: {
  active: ApplyPreviewState;
  path: string;
}): React.ReactElement {
  return (
    <div className="mb-8 rounded-lg border border-border bg-secondary/60 p-4">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Eye className="h-4 w-4 text-primary" />
        Admin preview — what a visitor sees. Nothing here is live, and forms
        are inert.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {APPLY_PREVIEW_STATES.map((state) => (
          <Link
            key={state}
            href={`${path}?preview=${state}`}
            className={
              state === active
                ? "rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
                : "rounded-md border border-input px-3 py-1 text-xs hover:bg-muted"
            }
          >
            {LABELS[state]}
          </Link>
        ))}
        <Link
          href={path}
          className="rounded-md px-3 py-1 text-xs text-muted-foreground underline"
        >
          Exit preview
        </Link>
      </div>
    </div>
  );
}
