/**
 * Which in-app viewer a stored file gets. Browsers render PDFs, images, audio
 * and video natively; Office documents go through Microsoft's public viewer,
 * which needs a URL it can fetch (our 60-minute signed URL). Anything else is
 * download-only.
 */
export type ViewerKind = "pdf" | "image" | "video" | "audio" | "office" | "none";

const OFFICE = new Set([
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
const OFFICE_EXT = /\.(docx?|xlsx?|pptx?)$/i;

export function viewerKind(mime: string | null | undefined, name?: string | null): ViewerKind {
  const m = (mime ?? "").toLowerCase();
  if (m === "application/pdf" || /\.pdf$/i.test(name ?? "")) return "pdf";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (OFFICE.has(m) || OFFICE_EXT.test(name ?? "")) return "office";
  return "none";
}

export function officeViewerUrl(signedUrl: string): string {
  return `https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(signedUrl)}`;
}

/** Source tables the viewer page can resolve a file from. */
export const VIEWER_SOURCES = ["course", "seminary", "lesson"] as const;
export type ViewerSource = (typeof VIEWER_SOURCES)[number];

/** `pdf` = the PDF rendition, `ms` = Microsoft's viewer on the original. Omitted = best available. */
export type ViewerMode = "pdf" | "ms";

export function viewerHref(source: ViewerSource, id: string, mode?: ViewerMode): string {
  return `/files?s=${source}&id=${encodeURIComponent(id)}${mode ? `&v=${mode}` : ""}`;
}

/** Where an original's PDF rendition lives: same bucket, same folder, so the same storage RLS applies. */
export function renditionPath(originalPath: string): string {
  return `${originalPath}.pdf`;
}
