// Page for `/courses/[courseId]/discussions/new`.
import { AuthForm } from "@/components/auth-form";
import { RichTextEditor } from "@/components/rich-text/rich-text-editor";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createThread } from "@/lib/actions/discussions";
import { requireApproved } from "@/lib/auth";

export const metadata = { title: "New discussion" };

export default async function NewDiscussionPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireApproved();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Start a discussion</CardTitle>
      </CardHeader>
      <CardContent>
        <AuthForm action={createThread} submitLabel="Post discussion">
          <input type="hidden" name="courseId" value={courseId} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="title">Topic</Label>
            <Input id="title" name="title" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Your post</Label>
            <RichTextEditor
              name="bodyJson"
              ariaLabel="Your post"
              placeholder="Share your thoughts…"
              namespace="lms-discussion"
              minHeightClass="min-h-40"
            />
          </div>
        </AuthForm>
      </CardContent>
    </Card>
  );
}
