// Page for `/courses/[courseId]/manage/resources`.
import { Download, ExternalLink, Trash2 } from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/confirm-button";
import { LinkTitleAutofill } from "@/components/link-title-autofill";
import { ResourceUpload } from "@/components/resource-upload";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  addResourceLink,
  deleteResource,
  updateResource,
} from "@/lib/actions/resources";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Manage resources" };

export default async function ManageResourcesPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();

  const { data: resources } = await supabase
    .from("course_resources")
    .select("*")
    .eq("course_id", courseId)
    .order("sort_order")
    .order("created_at");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Textbook &amp; Resources</CardTitle>
        <CardDescription>
          Course-wide reading and reference material — visible to enrolled
          students on the Resources tab. Removing a resource hides it from
          everyone — an admin can restore it, nothing is ever lost.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {(resources ?? []).length > 0 && (
          <ul className="flex flex-col gap-2">
            {(resources ?? []).map((r) => (
              <li
                key={r.id}
                className="rounded-md border border-border px-3 py-2 text-sm"
              >
                <div className="flex items-center gap-2">
                  {r.kind === "file" ? (
                    <Download className="h-4 w-4 text-primary" />
                  ) : (
                    <ExternalLink className="h-4 w-4 text-primary" />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {r.title}
                    {r.author && (
                      <span className="text-muted-foreground">
                        {" "}
                        — {r.author}
                      </span>
                    )}
                  </span>
                  {r.requirement === "required" && (
                    <Badge variant="success">Required</Badge>
                  )}
                  <form action={deleteResource}>
                    <input type="hidden" name="courseId" value={courseId} />
                    <input type="hidden" name="resourceId" value={r.id} />
                    <ConfirmButton
                      size="icon"
                      variant="ghost"
                      message={`Remove “${r.title}” from this course?`}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </ConfirmButton>
                  </form>
                </div>
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                    Edit details
                  </summary>
                  <div className="mt-3">
                    <AuthForm action={updateResource} submitLabel="Save details">
                      <input type="hidden" name="courseId" value={courseId} />
                      <input type="hidden" name="resourceId" value={r.id} />
                      <Input name="title" defaultValue={r.title} required />
                      <Input
                        name="author"
                        defaultValue={r.author ?? ""}
                        placeholder="Author (optional)"
                      />
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        Materials designation
                        <select
                          name="requirement"
                          defaultValue={r.requirement}
                          className="h-8 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                        >
                          <option value="suggested">Suggested</option>
                          <option value="required">Required</option>
                        </select>
                      </label>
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
              </li>
            ))}
          </ul>
        )}

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-medium">Upload a file</p>
            <ResourceUpload courseId={courseId} />
            <p className="mt-1 text-xs text-muted-foreground">
              PDFs, EPUBs, docs — up to 50 MB.
            </p>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Add a link</p>
            <AuthForm action={addResourceLink} submitLabel="Add link">
              <input type="hidden" name="courseId" value={courseId} />
              <LinkTitleAutofill courseId={courseId}>
                <Input name="author" placeholder="Author (optional)" />
              </LinkTitleAutofill>
            </AuthForm>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
