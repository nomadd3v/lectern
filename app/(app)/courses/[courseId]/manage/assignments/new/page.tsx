// Page for `/courses/[courseId]/manage/assignments/new`.
import { AuthForm } from "@/components/auth-form";
import { DueDatePicker } from "@/components/due-date-picker";
import { LessonEditorDynamic } from "@/components/editor/lesson-editor-dynamic";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createAssignment } from "@/lib/actions/assignments";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "New assignment" };

export default async function NewAssignmentPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const { course } = await requireCourseInstructor(courseId);

  let termEndsOn: string | null = null;
  if (course.cohort_id) {
    const supabase = await createClient();
    const { data: cohort } = await supabase
      .from("cohorts")
      .select("ends_on")
      .eq("id", course.cohort_id)
      .maybeSingle();
    termEndsOn = cohort?.ends_on ?? null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>New assignment</CardTitle>
      </CardHeader>
      <CardContent>
        <AuthForm action={createAssignment} submitLabel="Create assignment">
          <input type="hidden" name="courseId" value={courseId} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="title">Title</Label>
            <Input id="title" name="title" required />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dueAt">Due date (optional)</Label>
              <DueDatePicker id="dueAt" termEndsOn={termEndsOn} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pointsPossible">Points</Label>
              <Input
                id="pointsPossible"
                name="pointsPossible"
                type="number"
                min={1}
                defaultValue={100}
                required
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="requiredForCompletion"
              value="1"
              className="h-4 w-4"
            />
            Required for completion (e.g. the final paper)
          </label>
          <div className="flex flex-col gap-1.5">
            <Label>Instructions</Label>
            <LessonEditorDynamic initialMd="" name="instructionsMd" courseId={courseId} />
          </div>
        </AuthForm>
      </CardContent>
    </Card>
  );
}
