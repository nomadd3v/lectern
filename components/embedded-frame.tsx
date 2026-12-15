// Component: embedded frame.
"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, Loader2, RotateCw } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

const SLOW_AFTER_MS = 12_000;

/**
 * An <iframe> with a visible loading state. Microsoft's Office viewer can take
 * 10–20 s on a cold document and paints nothing until it's ready, so without
 * this students can't tell "still loading" from "hung". After SLOW_AFTER_MS we
 * surface the escape hatches (retry / open in new tab / download).
 *
 * `onLoad` fires when the viewer shell arrives, not when the document is
 * fully rendered — close enough to be honest, and the best signal a
 * cross-origin frame gives us.
 */
export function EmbeddedFrame({
  src,
  title,
  openUrl,
  downloadUrl,
  hint,
  className,
}: {
  src: string;
  title: string;
  openUrl: string;
  downloadUrl: string;
  hint?: string;
  className?: string;
}): React.ReactElement {
  const [loaded, setLoaded] = useState(false);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loaded) return;
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [loaded, attempt]);

  function retry(): void {
    setLoaded(false);
    setSlow(false);
    setAttempt((n) => n + 1);
  }

  return (
    <div className={`relative ${className ?? ""}`}>
      <iframe
        key={attempt}
        src={src}
        title={title}
        className="h-full w-full rounded-md border border-border bg-muted"
        onLoad={() => setLoaded(true)}
      />
      {!loaded && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-md bg-card/90 p-6 text-center"
        >
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium">Loading preview…</p>
          {hint && !slow && <p className="max-w-sm text-xs text-muted-foreground">{hint}</p>}
          {slow && (
            <>
              <p className="max-w-sm text-xs text-muted-foreground">
                Still working. If nothing appears in a few more seconds, the viewer may be
                stuck — try again or open the file directly.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={retry}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <RotateCw className="h-4 w-4" /> Try again
                </button>
                <a
                  href={openUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <ExternalLink className="h-4 w-4" /> Open in new tab
                </a>
                <a href={downloadUrl} className={buttonVariants({ variant: "default", size: "sm" })}>
                  <Download className="h-4 w-4" /> Download
                </a>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
