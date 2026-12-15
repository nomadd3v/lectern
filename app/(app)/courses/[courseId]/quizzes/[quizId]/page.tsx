// Page for `/courses/[courseId]/quizzes/[quizId]`.
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { QuizTaker, type TakerQuestion } from "@/components/quiz-taker";
import { shuffleQuiz } from "@/lib/quiz-shuffle";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, percent } from "@/lib/utils";

export const metadata = { title: "Quiz" };

export default async function QuizPage({
  params,
}: {
  params: Promise<{ courseId: string; quizId: string }>;
}): Promise<React.ReactElement> {
  const { courseId, quizId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  const [{ data: quiz }, { data: questions }, { data: attempts }] =
    await Promise.all([
      supabase
        .from("quizzes")
        .select("*")
        .eq("id", quizId)
        .eq("course_id", courseId)
        .maybeSingle(),
      supabase
        .from("quiz_questions")
        .select("id, prompt, sort_order, quiz_options(id, label, sort_order)")
        .eq("quiz_id", quizId)
        .order("sort_order"),
      supabase
        .from("quiz_attempts")
        .select("*")
        .eq("quiz_id", quizId)
        .eq("student_id", profile.id)
        .order("attempt_number"),
    ]);
  if (!quiz) notFound();

  const realStaff = isStaff(profile);
  const staff = realStaff && !(await viewingAsStudent());
  // Drafts 404 for the student surface: RLS already hides them from real
  // students; this keeps view-as-student faithful for staff (ADR-009).
  if (!staff && !quiz.published_at) notFound();
  const used = (attempts ?? []).length;
  const remaining = quiz.attempt_limit - used;
  // Course staff test freely — the RPC waives their attempt limit (ADR-004).
  const canAttempt = remaining > 0 || realStaff;

  // Note: quiz_options carry no correctness data by design — nothing sensitive
  // reaches the client here.
  const authored: TakerQuestion[] = (questions ?? []).map((q) => ({
    id: q.id,
    prompt: q.prompt,
    options: [...q.quiz_options]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((o) => ({ id: o.id, label: o.label })),
  }));
  // Fresh order per attempt, derived (not stored) from student + quiz + attempt
  // number, so a reload keeps the order and the next attempt changes it. Display
  // only: grading is by option id (submit_quiz_attempt).
  const orderFor = (attempt: number): TakerQuestion[] =>
    shuffleQuiz(authored, {
      studentId: profile.id,
      quizId,
      attempt,
      enabled: quiz.shuffle_choices,
    });
  const takerQuestions = orderFor(used + 1);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <Link
          href={`/courses/${courseId}/quizzes`}
          className="focus-ring eyebrow w-fit rounded-sm hover:underline"
        >
          Quiz
        </Link>
        <h2 className="font-display text-[26px] font-black leading-tight tracking-[-0.012em]">
          {quiz.title}
        </h2>
        <p className="max-w-[64ch] text-[15px] text-muted-foreground">
          {takerQuestions.length} question{takerQuestions.length === 1 ? "" : "s"}
          {" · "}multiple choice{" · "}your best of {quiz.attempt_limit} attempt
          {quiz.attempt_limit === 1 ? "" : "s"} counts
          {!staff && ` · ${used} used`}
          {realStaff && !staff && " (staff test mode — the limit isn't enforced for you)"}
        </p>
        {quiz.description && (
          <p className="max-w-[64ch] text-[15px] text-foreground-soft">{quiz.description}</p>
        )}
        {staff && (
          <p className="text-sm text-muted-foreground">
            You&apos;re viewing as staff.{" "}
            <Link
              href={`/courses/${courseId}/manage/quizzes/${quizId}`}
              className="font-semibold text-primary-ink underline underline-offset-4"
            >
              Edit quiz →
            </Link>
          </p>
        )}
      </div>

      {(attempts ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Your attempts</CardTitle>
          </CardHeader>
          <CardContent className="px-0 pb-0 pt-3">
            <ul className="flex flex-col">
              {(attempts ?? []).map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-6 py-3 text-sm"
                >
                  <span className="font-semibold">Attempt {a.attempt_number}</span>
                  <span className="flex-1 text-muted-foreground">
                    {formatDateTime(a.submitted_at)}
                  </span>
                  <Badge variant="secondary">
                    {a.score}/{a.total} · {percent(a.score, a.total)}
                  </Badge>
                  <details className="basis-full text-muted-foreground">
                    <summary className="focus-ring w-fit cursor-pointer rounded-sm text-[13px] font-semibold text-primary-ink">
                      Review your answers
                    </summary>
                    <ol className="mt-2 flex flex-col gap-3 text-foreground-soft">
                      {orderFor(a.attempt_number).map((q, qi) => {
                        const picked = (a.answers as Record<string, string> | null)?.[q.id];
                        return (
                          <li key={q.id}>
                            <p className="font-semibold text-foreground">
                              {qi + 1}. {q.prompt}
                            </p>
                            <ul className="mt-1 flex flex-col gap-0.5 pl-4">
                              {q.options.map((o, oi) => (
                                <li
                                  key={o.id}
                                  className={o.id === picked ? "font-semibold text-foreground" : undefined}
                                >
                                  {String.fromCharCode(65 + oi)}. {o.label}
                                  {o.id === picked && " ← your answer"}
                                </li>
                              ))}
                            </ul>
                          </li>
                        );
                      })}
                    </ol>
                  </details>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {!staff &&
        (takerQuestions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            This quiz has no questions yet.
          </p>
        ) : canAttempt ? (
          <QuizTaker
            courseId={courseId}
            quizId={quizId}
            questions={takerQuestions}
            attemptNumber={used + 1}
          />
        ) : (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              You&apos;ve used all your attempts for this quiz.
            </CardContent>
          </Card>
        ))}
    </div>
  );
}
