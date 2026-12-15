// Page for `/about`.
import Link from "next/link";
import { Download, ExternalLink, FileText, Trash2 } from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { ConfirmButton } from "@/components/confirm-button";
import { ManagedContent } from "@/components/managed-content";
import { Markdown } from "@/components/markdown";
import { ResourceUpload } from "@/components/resource-upload";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addSeminaryResourceLink,
  deleteSeminaryResource,
  updateAboutPage,
  updateSeminaryResource,
} from "@/lib/actions/seminary";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { aboutManagedCopy } from "@/lib/managed-content/pages/about";
import { createClient } from "@/lib/supabase/server";
import { STORAGE_BUCKET } from "@/lib/storage-paths";
import { viewerHref, viewerKind } from "@/lib/file-viewer";
import { officePreloadUrls } from "@/lib/office-preload";
import { OfficeActions } from "@/components/office-actions";
import { warmOfficeViewer } from "@/components/office-warmup";
import { formatBytes } from "@/lib/format-bytes";

export const metadata = { title: "About the Seminary" };

export default async function AboutPage({
  searchParams,
}: {
  searchParams: Promise<{ mc?: string }>;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const { mc } = await searchParams;
  const editMode = mc === "edit";
  const supabase = await createClient();

  const [{ data: page }, { data: resources }] = await Promise.all([
    supabase
      .from("seminary_pages")
      .select("content_md")
      .eq("slug", "about")
      .maybeSingle(),
    supabase
      .from("seminary_resources")
      .select("*")
      .order("sort_order")
      .order("created_at"),
  ]);

  const signed = new Map<string, string>();
  for (const r of resources ?? []) {
    if (r.kind !== "file" || !r.storage_path) continue;
    const { data } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(r.storage_path, 3600, { download: true });
    if (data) signed.set(r.id, data.signedUrl);
  }

  const staff = isStaff(profile) && !(await viewingAsStudent());
  const admin = profile.role === "admin" && staff;
  const hasIntro = Boolean(page?.content_md?.trim());
  const resourceList = resources ?? [];
  if (resourceList.some((r) => r.kind === "file" && viewerKind(r.mime_type, r.storage_path) === "office")) warmOfficeViewer();
  const msUrls = await officePreloadUrls(
    supabase,
    resourceList.filter((r) => r.kind === "file" && viewerKind(r.mime_type, r.storage_path) === "office"),
  );

  // Dynamic body for the "About" card: markdown OR an admin-only empty note,
  // plus the admin markdown editor. The non-admin "coming soon" empty state is
  // managed copy (rendered by aboutManagedCopy when showIntroComingSoon).
  const introSlot = (
    <>
      {hasIntro ? (
        <Markdown>{page!.content_md!}</Markdown>
      ) : admin ? (
        <p className="text-sm text-muted-foreground">
          Nothing here yet — write the seminary introduction below.
        </p>
      ) : null}
      {admin && (
        <details className="mt-4">
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
            Edit this page
          </summary>
          <div className="mt-3">
            <AuthForm action={updateAboutPage} submitLabel="Save page">
              <Textarea
                name="contentMd"
                rows={12}
                defaultValue={page?.content_md ?? ""}
                placeholder="Markdown — the seminary's story, program overview, contact info…"
              />
            </AuthForm>
          </div>
        </details>
      )}
    </>
  );

  // Dynamic body for the "Seminary materials" card: the resource list and the
  // staff upload/link forms. The empty-state sentence is managed copy.
  const materialsSlot = (
    <>
      {resourceList.length > 0 && (
        <ul className="flex flex-col gap-2">
          {resourceList.map((r) => (
            <li
              key={r.id}
              className="rounded-md border border-border px-3 py-2 text-sm"
            >
              <div className="flex items-center gap-2">
                {r.kind === "file" ? (
                  <Link
                    href={viewerHref("seminary", r.id)}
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
                ) : (
                  <a
                    href={r.url ?? "#"}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 flex-1 items-center gap-2 hover:underline"
                  >
                    <ExternalLink className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate">
                      {r.title}
                      {r.author && (
                        <span className="text-muted-foreground"> — {r.author}</span>
                      )}
                    </span>
                  </a>
                )}
                {r.kind === "file" && viewerKind(r.mime_type, r.storage_path) === "office" && (
                  <OfficeActions
                    source="seminary"
                    id={r.id}
                    title={r.title}
                    hasPdf={Boolean(r.pdf_rendition_path)}
                    downloadUrl={signed.get(r.id) ?? "#"}
                    msUrl={msUrls.get(r.id)}
                  />
                )}
                {r.kind === "file" && viewerKind(r.mime_type, r.storage_path) !== "office" && (
                  <a
                    href={signed.get(r.id) ?? "#"}
                    aria-label={`Download ${r.title}`}
                    title="Download"
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Download className="h-4 w-4" />
                  </a>
                )}
                {r.size_bytes != null && (
                  <span className="text-xs text-muted-foreground">
                    {formatBytes(r.size_bytes)}
                  </span>
                )}
                {staff && (
                  <form action={deleteSeminaryResource}>
                    <input type="hidden" name="resourceId" value={r.id} />
                    <ConfirmButton
                      size="icon"
                      variant="ghost"
                      message={`Remove “${r.title}” from the seminary library?`}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </ConfirmButton>
                  </form>
                )}
              </div>
              {staff && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                    Edit details
                  </summary>
                  <div className="mt-3">
                    <AuthForm
                      action={updateSeminaryResource}
                      submitLabel="Save details"
                    >
                      <input type="hidden" name="resourceId" value={r.id} />
                      <Input name="title" defaultValue={r.title} required />
                      <Input
                        name="author"
                        defaultValue={r.author ?? ""}
                        placeholder="Author (optional)"
                      />
                      {r.kind === "link" && (
                        <Input
                          name="url"
                          type="url"
                          defaultValue={r.url ?? ""}
                          required
                        />
                      )}
                    </AuthForm>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}

      {staff && (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-medium">Upload a file</p>
            <ResourceUpload />
            <p className="mt-1 text-xs text-muted-foreground">
              PDFs, images, docs — up to 50 MB.
            </p>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Add a link</p>
            <AuthForm action={addSeminaryResourceLink} submitLabel="Add link">
              <Input name="title" placeholder="Title" required />
              <Input name="author" placeholder="Author (optional)" />
              <Input name="url" type="url" placeholder="https://…" required />
            </AuthForm>
          </div>
        </div>
      )}
    </>
  );

  return (
    <ManagedContent
      slug="about"
      path="/about"
      edit={editMode}
      subtree={aboutManagedCopy({
        introSlot,
        showIntroComingSoon: !hasIntro && !admin,
        materialsSlot,
        showMaterialsEmpty: resourceList.length === 0,
      })}
    />
  );
}
