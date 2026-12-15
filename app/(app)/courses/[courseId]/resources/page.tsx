// Page for `/courses/[courseId]/resources`.
import Link from "next/link";
import { BookOpen, Download, ExternalLink, FileText } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireApproved } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STORAGE_BUCKET } from "@/lib/storage-paths";
import { viewerHref, viewerKind } from "@/lib/file-viewer";
import { officePreloadUrls } from "@/lib/office-preload";
import { OfficeActions } from "@/components/office-actions";
import { warmOfficeViewer } from "@/components/office-warmup";
import { formatBytes } from "@/lib/format-bytes";
import { EmptyState } from "@/components/empty-state";

export const metadata = { title: "Textbook & Resources" };

export default async function CourseResourcesPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireApproved();
  const supabase = await createClient();

  const { data: resources } = await supabase
    .from("course_resources")
    .select("*")
    .eq("course_id", courseId)
    .order("sort_order")
    .order("created_at");

  // Download links are signed under the requesting user's session — the
  // Storage RLS policy is the download authz. Titles open the in-app viewer.
  const signed = new Map<string, string>();
  for (const r of resources ?? []) {
    if (r.kind !== "file" || !r.storage_path) continue;
    const { data } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(r.storage_path, 3600, { download: true });
    if (data) signed.set(r.id, data.signedUrl);
  }

  if ((resources ?? []).some((r) => r.kind === "file" && viewerKind(r.mime_type, r.storage_path) === "office")) {
    warmOfficeViewer();
  }
  // Microsoft preload URLs (view disposition, same RLS as /files) for the first 2 Office files.
  const msUrls = await officePreloadUrls(
    supabase,
    (resources ?? []).filter((r) => r.kind === "file" && viewerKind(r.mime_type, r.storage_path) === "office"),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-primary" />
          Textbook &amp; Resources
        </CardTitle>
        <CardDescription>
          Course-wide reading and reference material.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {(resources ?? []).length === 0 && (
          <EmptyState
            icon={BookOpen}
            title="No resources yet"
            body="Reading and reference material will be posted here."
            className="py-6"
          />
        )}
        {(["required", "suggested"] as const).map((group) => {
          const items = (resources ?? []).filter(
            (r) => r.requirement === group
          );
          if (items.length === 0) return null;
          return (
            <div key={group} className="flex flex-col gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {group === "required"
                  ? "Required materials"
                  : "Suggested materials"}
              </p>
              {items.map((r) =>
                r.kind === "file" ? (
                  <div
                    key={r.id}
                    className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
                  >
                    <Link
                      href={viewerHref("course", r.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 hover:underline"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate">
                        {r.title}
                        {r.author && (
                          <span className="text-muted-foreground"> — {r.author}</span>
                        )}
                      </span>
                    </Link>
                    {r.size_bytes != null && (
                      <span className="text-xs text-muted-foreground">
                        {formatBytes(r.size_bytes)}
                      </span>
                    )}
                    {viewerKind(r.mime_type, r.storage_path) === "office" ? (
                      <OfficeActions
                        source="course"
                        id={r.id}
                        title={r.title}
                        hasPdf={Boolean(r.pdf_rendition_path)}
                        downloadUrl={signed.get(r.id) ?? "#"}
                        msUrl={msUrls.get(r.id)}
                      />
                    ) : (
                    <a
                      href={signed.get(r.id) ?? "#"}
                      aria-label={`Download ${r.title}`}
                      title="Download"
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                    )}
                  </div>
                ) : (
                  <a
                    key={r.id}
                    href={r.url ?? "#"}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-muted"
                  >
                    <ExternalLink className="h-4 w-4 text-primary" />
                    <span className="min-w-0 flex-1 truncate">
                      {r.title}
                      {r.author && (
                        <span className="text-muted-foreground"> — {r.author}</span>
                      )}
                    </span>
                  </a>
                )
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
