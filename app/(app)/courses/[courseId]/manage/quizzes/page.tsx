// Page for `/courses/[courseId]/manage/quizzes`.
import Link from "next/link";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/empty-state";
import { HelpCircle } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Manage quizzes" };

export default async function ManageQuizzesPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { data: quizzes } = await supabase
    .from("quizzes")
    .select("id, title, attempt_limit, published_at, quiz_questions(id), quiz_attempts(id)")
    .eq("course_id", courseId)
    .order("created_at");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Link href={`/courses/${courseId}/manage/quizzes/new`}>
          <Button>
            <Plus className="h-4 w-4" /> New quiz
          </Button>
        </Link>
      </div>
      <Card>
        <CardContent className="p-4">
          {(quizzes ?? []).length === 0 ? (
            <EmptyState
              icon={HelpCircle}
              title="No quizzes yet"
              body="Build the first quiz and publish it when it’s ready."
              action={
                <Link href={`/courses/${courseId}/manage/quizzes/new`} className={buttonVariants()}>
                  <Plus className="h-4 w-4" /> New quiz
                </Link>
              }
            />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {(quizzes ?? []).map((q) => (
                <li key={q.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-sm font-medium">
                      {q.title}
                      {!q.published_at && <Badge variant="outline">Draft</Badge>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {q.quiz_questions.length} questions ·{" "}
                      {q.quiz_attempts.length} attempts · students get{" "}
                      {q.attempt_limit} {q.attempt_limit === 1 ? "try" : "tries"}
                    </p>
                  </div>
                  <Link href={`/courses/${courseId}/manage/quizzes/${q.id}`}>
                    <Button size="sm" variant="outline">
                      <Pencil className="h-4 w-4" /> Edit
                    </Button>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
