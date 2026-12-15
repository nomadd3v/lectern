// Page for `/courses/[courseId]/manage/quizzes/new`.
import { AuthForm } from "@/components/auth-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createQuiz } from "@/lib/actions/quizzes";
import { requireCourseInstructor } from "@/lib/auth";

export const metadata = { title: "New quiz" };

export default async function NewQuizPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireCourseInstructor(courseId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>New quiz</CardTitle>
      </CardHeader>
      <CardContent>
        <AuthForm action={createQuiz} submitLabel="Create quiz">
          <input type="hidden" name="courseId" value={courseId} />
          <input type="hidden" name="description" value="" />
          <input type="hidden" name="attemptLimit" value="1" />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              name="title"
              placeholder="e.g. Chapter 3 check-in"
              autoFocus
              required
            />
          </div>
        </AuthForm>
        <p className="mt-3 text-xs text-muted-foreground">
          You&apos;ll land in the question builder next — add a description
          or change how many tries students get from quiz settings there.
        </p>
      </CardContent>
    </Card>
  );
}
