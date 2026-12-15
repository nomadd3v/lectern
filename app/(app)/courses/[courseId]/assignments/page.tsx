// Page for `/courses/[courseId]/assignments`.
import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";

export const metadata = { title: "Assignments" };

export default async function AssignmentsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  const [{ data: assignments }, { data: mySubmissions }] = await Promise.all([
    supabase
      .from("assignments")
      .select("id, title, due_at, points_possible")
      .eq("course_id", courseId)
      .order("due_at", { ascending: true, nullsFirst: false }),
    supabase
      .from("submissions")
      .select("assignment_id, score")
      .eq("student_id", profile.id),
  ]);

  const submissionByAssignment = new Map(
    (mySubmissions ?? []).map((s) => [s.assignment_id, s])
  );
  const student = !isStaff(profile) || (await viewingAsStudent());

  return (
    <Card>
      <CardContent className="p-4">
        {(assignments ?? []).length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No assignments yet"
            body="Your instructor hasn’t posted any assignments for this course."
          />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {(assignments ?? []).map((a) => {
              const sub = submissionByAssignment.get(a.id);
              return (
                <li key={a.id}>
                  <Link
                    href={`/courses/${courseId}/assignments/${a.id}`}
                    className="flex items-center gap-3 px-2 py-3 text-sm hover:bg-muted"
                  >
                    <ClipboardList className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 font-medium">{a.title}</span>
                    {student &&
                      (sub ? (
                        sub.score != null ? (
                          <Badge variant="success">
                            {sub.score}/{a.points_possible}
                          </Badge>
                        ) : (
                          <Badge variant="secondary">submitted</Badge>
                        )
                      ) : (
                        <Badge variant="outline">not submitted</Badge>
                      ))}
                    <span className="text-xs text-muted-foreground">
                      {a.due_at ? `Due ${formatDateTime(a.due_at)}` : "No due date"}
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
