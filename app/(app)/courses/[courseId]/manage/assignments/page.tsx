// Page for `/courses/[courseId]/manage/assignments`.
import Link from "next/link";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";
import { ClipboardList } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Manage assignments" };

export default async function ManageAssignmentsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();

  const { data: assignments } = await supabase
    .from("assignments")
    .select("id, title, due_at, points_possible, submissions(id, score)")
    .eq("course_id", courseId)
    .order("due_at", { ascending: true, nullsFirst: false });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Link href={`/courses/${courseId}/manage/assignments/new`}>
          <Button>
            <Plus className="h-4 w-4" /> New assignment
          </Button>
        </Link>
      </div>
      <Card>
        <CardContent className="p-4">
          {(assignments ?? []).length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No assignments yet"
              body="Create the first assignment and set a due date."
              action={
                <Link href={`/courses/${courseId}/manage/assignments/new`} className={buttonVariants()}>
                  <Plus className="h-4 w-4" /> New assignment
                </Link>
              }
            />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {(assignments ?? []).map((a) => {
                const ungraded = a.submissions.filter(
                  (s) => s.score == null
                ).length;
                return (
                  <li key={a.id} className="flex items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{a.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {a.due_at
                          ? `Due ${formatDateTime(a.due_at)}`
                          : "No due date"}{" "}
                        · {a.points_possible} pts · {a.submissions.length}{" "}
                        submission{a.submissions.length === 1 ? "" : "s"}
                      </p>
                    </div>
                    {ungraded > 0 && (
                      <Badge variant="warning">{ungraded} to grade</Badge>
                    )}
                    <Link
                      href={`/courses/${courseId}/manage/assignments/${a.id}`}
                    >
                      <Button size="sm" variant="outline">
                        <Pencil className="h-4 w-4" /> Edit / Grade
                      </Button>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
