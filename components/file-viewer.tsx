// Component: file viewer.
import { Download, ExternalLink } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { officeViewerUrl, type ViewerKind } from "@/lib/file-viewer";
import { EmbeddedFrame } from "@/components/embedded-frame";

export function FileViewer({
  kind,
  url,
  downloadUrl,
  title,
}: {
  kind: ViewerKind;
  url: string;
  downloadUrl: string;
  title: string;
}): React.ReactElement {
  const frame = "h-[75vh] w-full";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <a href={downloadUrl} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Download className="h-4 w-4" /> Download
        </a>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ExternalLink className="h-4 w-4" /> Open in new tab
        </a>
        {kind === "office" && (
          <span className="text-xs text-muted-foreground">
            Rendered by Microsoft&rsquo;s document viewer &mdash; can take a moment to load.
          </span>
        )}
      </div>
      {kind === "pdf" && (
        <EmbeddedFrame
          src={url}
          title={title}
          openUrl={url}
          downloadUrl={downloadUrl}
          className={frame}
        />
      )}
      {kind === "office" && (
        <EmbeddedFrame
          src={officeViewerUrl(url)}
          title={title}
          openUrl={url}
          downloadUrl={downloadUrl}
          hint="Opening in Microsoft viewer… Excel and PowerPoint files render on Microsoft's servers, which usually takes 10–20 seconds the first time."
          className={frame}
        />
      )}
      {kind === "image" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={title} className="max-h-[75vh] w-auto rounded-md border border-border" />
      )}
      {kind === "video" && <video src={url} controls className="max-h-[75vh] w-full rounded-md" />}
      {kind === "audio" && <audio src={url} controls className="w-full" />}
      {kind === "none" && (
        <p className="text-sm text-muted-foreground">
          This file type can&rsquo;t be previewed in the browser. Use Download.
        </p>
      )}
    </div>
  );
}
