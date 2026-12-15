// Component: office actions.
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, ExternalLink, FileText, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { officeViewerUrl, viewerHref, type ViewerSource } from "@/lib/file-viewer";

/** Skip background preloading on phones and data-saver connections. */
function preloadAllowed(): boolean {
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean };
    userAgentData?: { mobile?: boolean };
  };
  if (nav.connection?.saveData) return false;
  if (nav.userAgentData?.mobile) return false;
  return !/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) && window.matchMedia("(min-width: 768px)").matches;
}

/**
 * The buttons for one Office file in a list: "View PDF" (fast rendition, when one exists),
 * "Open in Microsoft" and Download. When `msUrl` is given (the page passes it for the first two
 * Office files only) the Microsoft viewer is loaded in a hidden offscreen iframe once the page is
 * idle, and the button reveals that same warmed iframe. Without `msUrl` the button links to the
 * /files viewer instead.
 */
export function OfficeActions({
  source,
  id,
  title,
  hasPdf,
  downloadUrl,
  msUrl,
}: {
  source: ViewerSource;
  id: string;
  title: string;
  hasPdf: boolean;
  downloadUrl: string;
  msUrl?: string;
}): React.ReactElement {
  const [armed, setArmed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!msUrl || !preloadAllowed()) return;
    const arm = (): void => setArmed(true);
    if ("requestIdleCallback" in window) {
      const h = window.requestIdleCallback(arm, { timeout: 4000 });
      return () => window.cancelIdleCallback(h);
    }
    const t = setTimeout(arm, 1500);
    return () => clearTimeout(t);
  }, [msUrl]);

  const msSrc = msUrl ? officeViewerUrl(msUrl) : null;
  const btn = buttonVariants({ variant: "outline", size: "sm" });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {hasPdf && (
        <Link href={viewerHref(source, id, "pdf")} className={buttonVariants({ variant: "default", size: "sm" })}>
          <FileText className="h-4 w-4" /> View PDF
        </Link>
      )}
      {msSrc ? (
        <button type="button" className={btn} onClick={() => setOpen(true)}>
          <ExternalLink className="h-4 w-4" /> Open in Microsoft
        </button>
      ) : (
        <Link href={viewerHref(source, id, "ms")} className={btn}>
          <ExternalLink className="h-4 w-4" /> Open in Microsoft
        </Link>
      )}
      <a href={downloadUrl} className={btn} aria-label={`Download ${title}`}>
        <Download className="h-4 w-4" /> Download
      </a>
      {msSrc && (armed || open) && (
        <div
          className={
            open
              ? "fixed inset-4 z-50 flex flex-col gap-2 rounded-lg border border-border bg-card p-3 shadow-xl"
              : "pointer-events-none fixed -left-[9999px] top-0 h-[600px] w-[900px] opacity-0"
          }
          aria-hidden={!open}
        >
          {open && (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-medium">{title}</span>
              <button type="button" className={btn} onClick={() => setOpen(false)}>
                <X className="h-4 w-4" /> Close
              </button>
            </div>
          )}
          <iframe
            src={msSrc}
            title={title}
            tabIndex={open ? 0 : -1}
            className="h-full w-full flex-1 rounded-md border border-border bg-muted"
            data-office-preload={armed ? "1" : "0"}
          />
        </div>
      )}
    </div>
  );
}
