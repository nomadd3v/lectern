// Page for `/courses/[courseId]/quizzes`.
import Link from "next/link";
import { HelpCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { percent } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";

export const metadata = { title: "Quizzes" };

export default async function QuizzesPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  const [{ data: quizzes }, { data: attempts }] = await Promise.all([
    supabase
      .from("quizzes")
      .select("id, title, attempt_limit, published_at, quiz_questions(id)")
      .eq("course_id", courseId)
      .order("created_at"),
    supabase
      .from("quiz_attempts")
      .select("quiz_id, score, total")
      .eq("student_id", profile.id),
  ]);

  const best = new Map<string, { score: number; total: number }>();
  const counts = new Map<string, number>();
  for (const a of attempts ?? []) {
    counts.set(a.quiz_id, (counts.get(a.quiz_id) ?? 0) + 1);
    const prev = best.get(a.quiz_id);
    if (!prev || a.score / a.total > prev.score / prev.total) {
      best.set(a.quiz_id, { score: a.score, total: a.total });
    }
  }
  const student = !isStaff(profile) || (await viewingAsStudent());
  // RLS already hides drafts from real students; this filter makes
  // view-as-student faithful for staff (ADR-004 / ADR-009).
  const visible = (quizzes ?? []).filter((q) => !student || q.published_at);

  return (
    <Card>
      <CardContent className="p-4">
        {visible.length === 0 ? (
          <EmptyState
            icon={HelpCircle}
            title="No quizzes yet"
            body="Quizzes appear here once your instructor publishes them."
          />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {visible.map((q) => {
              const b = best.get(q.id);
              const used = counts.get(q.id) ?? 0;
              return (
                <li key={q.id}>
                  <Link
                    href={`/courses/${courseId}/quizzes/${q.id}`}
                    className="flex items-center gap-3 px-2 py-3 text-sm hover:bg-muted"
                  >
                    <HelpCircle className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 font-medium">
                      {q.title}
                    </span>
                    {!student && !q.published_at && (
                      <Badge variant="outline">Draft</Badge>
                    )}
                    {student &&
                      (b ? (
                        <Badge variant="success">
                          best {percent(b.score, b.total)}
                        </Badge>
                      ) : (
                        <Badge variant="outline">not attempted</Badge>
                      ))}
                    <span className="text-xs text-muted-foreground">
                      {q.quiz_questions.length} question
                      {q.quiz_questions.length === 1 ? "" : "s"}
                      {student && ` · ${used}/${q.attempt_limit} attempts used`}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
