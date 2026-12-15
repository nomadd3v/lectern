// Component: docx viewer.
import { unstable_cache } from "next/cache";
import { Download, ExternalLink } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { FileViewer } from "@/components/file-viewer";
import { docxUrlToHtml } from "@/lib/docx-html";
import { officeViewerUrl } from "@/lib/file-viewer";

/**
 * In-app Word viewer: the .docx is converted to sanitized HTML on the server
 * (mammoth) instead of waiting on Microsoft's viewer.
 *
 * Access control: the caller (`/files`) has ALREADY resolved the row and signed
 * the URL under the student's own session (table + storage RLS). The cache is
 * only consulted after that, and the signed URL is read via the closure rather
 * than the cache key, so a cache hit can never be reached by someone who could
 * not load the file. The key is the storage path (unique per upload — it embeds
 * a timestamp) plus size, so a replaced file never serves stale HTML.
 *
 * If conversion fails for any reason we fall back to Microsoft's viewer.
 */
export async function DocxViewer({
  storagePath,
  sizeBytes,
  url,
  downloadUrl,
  title,
}: {
  storagePath: string;
  sizeBytes: number | null;
  url: string;
  downloadUrl: string;
  title: string;
}): Promise<React.ReactElement> {
  let html: string | null = null;
  try {
    const cached = unstable_cache(() => docxUrlToHtml(url), [
      "docx-html-v1",
      storagePath,
      String(sizeBytes ?? 0),
    ], { revalidate: 60 * 60 * 24 * 7 });
    html = await cached();
  } catch {
    html = null;
  }
  if (html === null) {
    return <FileViewer kind="office" url={url} downloadUrl={downloadUrl} title={title} />;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <a href={downloadUrl} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Download className="h-4 w-4" /> Download
        </a>
        <a
          href={officeViewerUrl(url)}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ExternalLink className="h-4 w-4" /> Open in Microsoft viewer
        </a>
        <span className="text-xs text-muted-foreground">
          Simplified view for speed &mdash; use Download or the Microsoft viewer for exact layout.
        </span>
      </div>
      <article
        aria-label={title}
        className="docx-body mx-auto w-full max-w-3xl rounded-md border border-border bg-card px-6 py-8 text-[15px] leading-relaxed sm:px-12"
        // Sanitized by lib/docx-html.ts (allowlist) before it is cached or rendered.
        dangerouslySetInnerHTML={{ __html: html || "<p><em>This document has no text content.</em></p>" }}
      />
    </div>
  );
}

export function DocxSkeleton(): React.ReactElement {
  return (
    <div role="status" aria-live="polite" className="mx-auto w-full max-w-3xl rounded-md border border-border bg-card px-6 py-8 sm:px-12">
      <p className="mb-5 text-sm font-medium text-muted-foreground">Opening file…</p>
      <div className="flex animate-pulse flex-col gap-3" aria-hidden>
        <div className="h-6 w-2/3 rounded bg-muted" />
        <div className="h-3 w-full rounded bg-muted" />
        <div className="h-3 w-11/12 rounded bg-muted" />
        <div className="h-3 w-full rounded bg-muted" />
        <div className="h-3 w-3/4 rounded bg-muted" />
        <div className="mt-4 h-5 w-1/3 rounded bg-muted" />
        <div className="h-3 w-full rounded bg-muted" />
        <div className="h-3 w-5/6 rounded bg-muted" />
      </div>
    </div>
  );
}
