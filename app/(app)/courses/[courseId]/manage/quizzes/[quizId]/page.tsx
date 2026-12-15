// Page for `/courses/[courseId]/manage/quizzes/[quizId]`.
import { notFound } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { ConfirmButton } from "@/components/confirm-button";
import { QuizBuilder, type BuilderQuestion } from "@/components/quiz-builder";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { deleteQuiz, setQuizVisibility, updateQuiz } from "@/lib/actions/quizzes";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Quiz builder" };

export default async function QuizBuilderPage({
  params,
}: {
  params: Promise<{ courseId: string; quizId: string }>;
}): Promise<React.ReactElement> {
  const { courseId, quizId } = await params;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();

  const [{ data: quiz }, { data: questions }] = await Promise.all([
    supabase
      .from("quizzes")
      .select("*")
      .eq("id", quizId)
      .eq("course_id", courseId)
      .maybeSingle(),
    supabase
      .from("quiz_questions")
      .select("id, prompt, kind, sort_order, quiz_options(id, label, sort_order)")
      .eq("quiz_id", quizId)
      .order("sort_order"),
  ]);
  if (!quiz) notFound();

  // Staff-only table; instructors read the key to display it here.
  const { data: answers } = await supabase
    .from("quiz_answers")
    .select("question_id, correct_option_id")
    .in("question_id", (questions ?? []).map((q) => q.id));

  const correctByQuestion = new Map(
    (answers ?? []).map((a) => [a.question_id, a.correct_option_id])
  );

  const builderQuestions: BuilderQuestion[] = (questions ?? []).map((q) => ({
    id: q.id,
    prompt: q.prompt,
    kind: q.kind,
    sortOrder: q.sort_order,
    options: q.quiz_options.map((o) => ({
      id: o.id,
      label: o.label,
      sortOrder: o.sort_order,
    })),
    correctOptionId: correctByQuestion.get(q.id) ?? null,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Badge variant={quiz.published_at ? "success" : "outline"}>
            {quiz.published_at ? "Visible to students" : "Draft"}
          </Badge>
          <p className="text-xs text-muted-foreground">
            {quiz.published_at
              ? "Students can see and take this quiz."
              : "Hidden from students until you publish it."}
          </p>
        </div>
        <form action={setQuizVisibility}>
          <input type="hidden" name="courseId" value={courseId} />
          <input type="hidden" name="quizId" value={quizId} />
          <input
            type="hidden"
            name="visible"
            value={quiz.published_at ? "false" : "true"}
          />
          <Button size="sm" variant={quiz.published_at ? "outline" : "default"}>
            {quiz.published_at ? "Unpublish" : "Publish quiz"}
          </Button>
        </form>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Questions ({builderQuestions.length})</CardTitle>
          <CardDescription>
            Students never see which option is correct — the answer key lives
            in a staff-only table and scoring happens in the database.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QuizBuilder
            courseId={courseId}
            quizId={quizId}
            questions={builderQuestions}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quiz settings</CardTitle>
        </CardHeader>
        <CardContent>
          <AuthForm action={updateQuiz} submitLabel="Save changes" successMessage="Saved">
            <input type="hidden" name="courseId" value={courseId} />
            <input type="hidden" name="quizId" value={quizId} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">Title</Label>
              <Input id="title" name="title" defaultValue={quiz.title} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                name="description"
                rows={2}
                defaultValue={quiz.description}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="attemptLimit">How many tries students get</Label>
              <Input
                id="attemptLimit"
                name="attemptLimit"
                type="number"
                min={1}
                defaultValue={quiz.attempt_limit}
                className="w-24"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="requiredForCompletion"
                value="1"
                defaultChecked={quiz.is_required_for_completion}
                className="h-4 w-4"
              />
              Required for completion (e.g. the final test)
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="shuffleChoices"
                value="1"
                defaultChecked={quiz.shuffle_choices}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                Shuffle questions and answers
                <span className="block text-muted-foreground">
                  Each attempt shows a fresh order, so retries test recall, not position.
                  &ldquo;All/None of the above&rdquo; and &ldquo;Both…&rdquo; options stay last.
                </span>
              </span>
            </label>
          </AuthForm>
          <form action={deleteQuiz} className="mt-4">
            <input type="hidden" name="courseId" value={courseId} />
            <input type="hidden" name="quizId" value={quizId} />
            <ConfirmButton size="sm" message="Delete this quiz?">
              Delete quiz
            </ConfirmButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
