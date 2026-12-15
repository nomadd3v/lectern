// Page for `/files`.
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink, FileText } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FileViewer } from "@/components/file-viewer";
import { DocxSkeleton, DocxViewer } from "@/components/docx-viewer";
import { OfficeWarmup } from "@/components/office-warmup";
import { isDocx } from "@/lib/docx-html";
import { requireApproved } from "@/lib/auth";
import { VIEWER_SOURCES, viewerHref, viewerKind, type ViewerSource } from "@/lib/file-viewer";
import { formatBytes } from "@/lib/format-bytes";
import { createClient } from "@/lib/supabase/server";
import { STORAGE_BUCKET } from "@/lib/storage-paths";

export const metadata = { title: "View file" };

type FileRow = {
  title: string;
  storage_path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  pdf_rendition_path: string | null;
  back: string;
  backLabel: string;
};

// Resolve the row under the caller's session so table + storage RLS decide
// what they may see; nothing here bypasses policy.
async function loadFile(source: ViewerSource, id: string): Promise<FileRow | null> {
  const supabase = await createClient();
  if (source === "course") {
    const { data } = await supabase
      .from("course_resources")
      .select("title, storage_path, mime_type, size_bytes, pdf_rendition_path, course_id")
      .eq("id", id)
      .maybeSingle();
    return data
      ? { ...data, back: `/courses/${data.course_id}/resources`, backLabel: "Back to resources" }
      : null;
  }
  if (source === "seminary") {
    const { data } = await supabase
      .from("seminary_resources")
      .select("title, storage_path, mime_type, size_bytes, pdf_rendition_path")
      .eq("id", id)
      .maybeSingle();
    return data ? { ...data, back: "/about", backLabel: "Back to seminary library" } : null;
  }
  const { data } = await supabase
    .from("lesson_attachments")
    .select("title, storage_path, mime_type, size_bytes, pdf_rendition_path, lesson_id, lessons(course_id)")
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const courseId = (data.lessons as { course_id: string } | null)?.course_id;
  return {
    ...data,
    back: courseId ? `/courses/${courseId}/lessons/${data.lesson_id}` : "/courses",
    backLabel: "Back to lesson",
  };
}

export default async function FileViewPage({
  searchParams,
}: {
  searchParams: Promise<{ s?: string; id?: string; v?: string }>;
}): Promise<React.ReactElement> {
  await requireApproved();
  const { s, id, v } = await searchParams;
  // Bare /files has no file to show — it is only ever linked with ?s=&id=.
  if (!s && !id) redirect("/courses");
  if (!id || !VIEWER_SOURCES.includes(s as ViewerSource)) notFound();
  const file = await loadFile(s as ViewerSource, id);
  if (!file?.storage_path) notFound();

  const supabase = await createClient();
  const [{ data: view }, { data: dl }] = await Promise.all([
    supabase.storage.from(STORAGE_BUCKET).createSignedUrl(file.storage_path, 3600),
    supabase.storage.from(STORAGE_BUCKET).createSignedUrl(file.storage_path, 3600, { download: true }),
  ]);
  if (!view || !dl) notFound();

  const kind = viewerKind(file.mime_type, file.storage_path);
  const isOffice = kind === "office";
  // Rendition: same bucket + folder as the original, signed under the caller's session like the
  // original, so storage RLS authorizes it for exactly the same readers.
  const pdfPath = isOffice ? file.pdf_rendition_path : null;
  const { data: pdfView } = pdfPath
    ? await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(pdfPath, 3600)
    : { data: null };
  const isDocxFile = isOffice && isDocx(file.mime_type, file.storage_path);
  // Default: PDF when we have one (fast), except Word, which already has the fast in-app HTML path.
  const wantPdf = Boolean(pdfView) && (v === "pdf" || (v !== "ms" && !isDocxFile));
  const docx = isDocxFile && !wantPdf && v !== "ms";
  return (
    <Card>
      {isOffice && !wantPdf && <OfficeWarmup />}
      <CardHeader>
        <Link href={file.back} className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
          <ArrowLeft className="h-4 w-4" /> {file.backLabel}
        </Link>
        <CardTitle>{file.title}</CardTitle>
        {file.size_bytes != null && <CardDescription>{formatBytes(file.size_bytes)}</CardDescription>}
      </CardHeader>
      <CardContent>
        {isOffice && pdfView && (
          <div className="mb-3 flex flex-wrap gap-2">
            {wantPdf ? (
              <Link href={viewerHref(s as ViewerSource, id, "ms")} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <ExternalLink className="h-4 w-4" /> Open in Microsoft
              </Link>
            ) : (
              <Link href={viewerHref(s as ViewerSource, id, "pdf")} className={buttonVariants({ variant: "default", size: "sm" })}>
                <FileText className="h-4 w-4" /> View PDF
              </Link>
            )}
          </div>
        )}
        {wantPdf && pdfView ? (
          <FileViewer kind="pdf" url={pdfView.signedUrl} downloadUrl={dl.signedUrl} title={file.title} />
        ) : docx ? (
          <Suspense fallback={<DocxSkeleton />}>
            <DocxViewer
              storagePath={file.storage_path}
              sizeBytes={file.size_bytes}
              url={view.signedUrl}
              downloadUrl={dl.signedUrl}
              title={file.title}
            />
          </Suspense>
        ) : (
          <FileViewer kind={kind} url={view.signedUrl} downloadUrl={dl.signedUrl} title={file.title} />
        )}
      </CardContent>
    </Card>
  );
}
