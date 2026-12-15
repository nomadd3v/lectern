// Page for `/courses/[courseId]/grades`.
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { getGradeScale } from "@/lib/grade-scale";
import {
  categoryResults,
  courseGrade,
  fmtGrade,
  fmtPct,
  UNCATEGORIZED_ID,
  type GradedItem,
} from "@/lib/grades";
import { studentCourseGrades } from "@/lib/student-grades";
import { EmptyState } from "@/components/empty-state";
import { GraduationCap } from "lucide-react";

export const metadata = { title: "Grades" };

function ItemRow({ item }: { item: GradedItem }): React.ReactElement {
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <Badge variant="outline" className="w-24 justify-center">
        {item.kind}
      </Badge>
      <span className="min-w-0 flex-1 font-medium">{item.title}</span>
      <span className="text-muted-foreground">{item.detail}</span>
      <span className="w-14 text-right font-semibold">{fmtPct(item.pct)}</span>
    </li>
  );
}

export default async function CourseGradesPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const profile = await requireApproved();

  if (isStaff(profile) && !(await viewingAsStudent())) {
    return (
      <Card>
        <CardContent className="p-5 text-sm text-muted-foreground">
          Staff grades live in the{" "}
          <Link
            href={`/courses/${courseId}/manage/gradebook`}
            className="text-primary underline"
          >
            gradebook →
          </Link>
        </CardContent>
      </Card>
    );
  }

  const { items, categories } = await studentCourseGrades(courseId, profile.id);
  const scale = await getGradeScale();
  const grade = courseGrade(items, categories);
  const weighted = categories.length > 0;
  const results = weighted ? categoryResults(items, categories) : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Your grades{" "}
          <Badge variant="secondary" className="ml-2">
            {fmtGrade(grade, scale)}
          </Badge>
        </CardTitle>
        <CardDescription>
          Quizzes count your best attempt; ungraded work is left out rather than
          counted as zero.{" "}
          {weighted
            ? "This course is weighted by category — the percentages shown for each category are rescaled to the work graded so far."
            : "Your grade is the plain average of every graded item."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <EmptyState
            icon={GraduationCap}
            title="Nothing graded yet"
            body="No assignments or quizzes in this course yet."
            className="py-6"
          />
        ) : weighted ? (
          <div className="flex flex-col gap-5">
            {results.map((r) => (
              <div key={r.id}>
                <div className="flex items-baseline gap-2 border-b border-border pb-1">
                  <span className="font-semibold">{r.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.id === UNCATEGORIZED_ID
                      ? "not counted toward the course grade"
                      : `worth ${r.weight}%`}
                  </span>
                  <span className="ml-auto font-semibold">{fmtPct(r.pct)}</span>
                </div>
                {r.items.length === 0 ? (
                  <p className="py-2 text-sm text-muted-foreground">
                    Nothing in this category yet.
                  </p>
                ) : (
                  <ul className="flex flex-col divide-y divide-border">
                    {r.items.map((item) => (
                      <ItemRow key={`${item.kind}:${item.id}`} item={item} />
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {items.map((item) => (
              <ItemRow key={`${item.kind}:${item.id}`} item={item} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
