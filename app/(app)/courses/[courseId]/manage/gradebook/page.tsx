// Page for `/courses/[courseId]/manage/gradebook`.
import Link from "next/link";
import { ManualGradeCell } from "@/components/manual-grade-cell";
import { SaveStatusLine, SaveStatusProvider } from "@/components/save-status";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Stat, StatRow } from "@/components/ui/stat";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireCourseInstructor } from "@/lib/auth";
import { getGradeScale } from "@/lib/grade-scale";
import {
  buildGradedItems,
  courseGradeInputs,
  type StudentGradeData,
} from "@/lib/gradebook";
import {
  categoryResults,
  courseGrade,
  fmtPct,
  letterFor,
  weightTotal,
} from "@/lib/grades";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Gradebook" };

/** Second line of a column header (points / kind / weight). */
const SUB = "block text-xs font-normal normal-case tracking-normal";

export default async function GradebookPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const gb = await createClient();

  const inputs = await courseGradeInputs(courseId);
  const scale = await getGradeScale();
  const weighted = inputs.categories.length > 0;

  const [
    { data: enrollments },
    { data: submissions },
    { data: attempts },
    { data: manualGrades },
  ] = await Promise.all([
    supabase
      .from("enrollments")
      .select("student_id, profiles!enrollments_student_id_fkey(full_name)")
      .eq("course_id", courseId)
      .eq("status", "active")
      .order("created_at"),
    supabase
      .from("submissions")
      .select("assignment_id, student_id, score, assignments!inner(course_id)")
      .eq("assignments.course_id", courseId),
    supabase
      .from("quiz_attempts")
      .select("quiz_id, student_id, score, total, quizzes!inner(course_id)")
      .eq("quizzes.course_id", courseId),
    gb
      .from("manual_grades")
      .select("item_id, student_id, score")
      .in(
        "item_id",
        inputs.manualItems.length > 0
          ? inputs.manualItems.map((m) => m.id)
          : ["00000000-0000-0000-0000-000000000000"]
      ),
  ]);

  const key = (itemId: string, studentId: string): string =>
    `${itemId}:${studentId}`;
  const subMap = new Map(
    (submissions ?? []).map((s) => [key(s.assignment_id, s.student_id), s])
  );
  const manualMap = new Map(
    (manualGrades ?? []).map((m) => [
      key(m.item_id, m.student_id),
      m.score == null ? null : Number(m.score),
    ])
  );
  const attemptsByKey = new Map<string, { score: number; total: number }[]>();
  for (const a of attempts ?? []) {
    const k = key(a.quiz_id, a.student_id);
    const list = attemptsByKey.get(k) ?? [];
    list.push(a);
    attemptsByKey.set(k, list);
  }

  /** One student's items, built by the SAME helper the student's page uses. */
  function itemsFor(studentId: string): ReturnType<typeof buildGradedItems> {
    const data: StudentGradeData = {
      submissions: new Map(),
      attempts: new Map(),
      manual: new Map(),
    };
    for (const a of inputs.assignments) {
      const sub = subMap.get(key(a.id, studentId));
      if (sub) data.submissions.set(a.id, { score: sub.score });
    }
    for (const q of inputs.quizzes) {
      data.attempts.set(q.id, attemptsByKey.get(key(q.id, studentId)) ?? []);
    }
    for (const m of inputs.manualItems) {
      const k = key(m.id, studentId);
      if (manualMap.has(k)) {
        data.manual.set(m.id, { score: manualMap.get(k) ?? null });
      }
    }
    return buildGradedItems(inputs, data);
  }

  const total = weightTotal(inputs.categories);
  const totalOff = weighted && Math.abs(total - 100) > 0.001;

  // Header stats — the same per-student grades the table below renders.
  const grades = (enrollments ?? []).map((e) =>
    courseGrade(itemsFor(e.student_id), inputs.categories)
  );
  const graded = grades.filter((g): g is number => g != null);
  const classAvg = graded.length
    ? graded.reduce((a, b) => a + b, 0) / graded.length
    : null;
  const ungraded = (submissions ?? []).filter((x) => x.score == null).length;
  const noWork = grades.length - graded.length;

  return (
    <div className="flex flex-col gap-6">
    <StatRow>
      <Stat label="Class average" value={fmtPct(classAvg)} />
      <Stat
        label="Ungraded"
        value={ungraded}
        tone={ungraded > 0 ? "warning" : "default"}
        sub={ungraded > 0 ? "submissions waiting" : "all caught up"}
      />
      <Stat
        label="No graded work yet"
        value={noWork}
        sub={`of ${grades.length} student${grades.length === 1 ? "" : "s"}`}
      />
      <Stat
        label={weighted ? "Weights" : "Grading"}
        value={weighted ? `${total}%` : "Flat"}
        tone={weighted ? (totalOff ? "warning" : "success") : "default"}
        sub={
          weighted ? (
            totalOff ? "must total 100%" : "balanced"
          ) : (
            <Link
              href={`/courses/${courseId}/manage/categories`}
              className="font-semibold text-primary-ink underline underline-offset-4"
            >
              Add weighting
            </Link>
          )
        }
      />
    </StatRow>
    <Card>
      <CardHeader>
        <CardTitle>Gradebook</CardTitle>
        <CardDescription>
          Assignments show points; quizzes show the best attempt; manual items
          (participation and the like) are typed straight into the grid.{" "}
          {weighted ? (
            <>
              This course is <strong>weighted</strong> —{" "}
              {inputs.categories
                .map((c) => `${c.name} ${c.weight}%`)
                .join(" · ")}
              . The course grade rescales across the categories that have
              graded work, so empty categories don&rsquo;t drag it down.
            </>
          ) : (
            <>
              This course uses a <strong>flat average</strong> of graded items.
              Add weighted categories under{" "}
              <Link
                href={`/courses/${courseId}/manage/categories`}
                className="text-primary underline"
              >
                Weighting
              </Link>
              .
            </>
          )}
          {totalOff && (
            <strong className="mt-1 block text-destructive">
              Category weights total {total}%, not 100% — fix them under
              Weighting.
            </strong>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {(enrollments ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No students enrolled yet.
          </p>
        ) : (
          <SaveStatusProvider>
            {inputs.manualItems.length > 0 && (
              <div className="mb-3 flex justify-end">
                <SaveStatusLine />
              </div>
            )}
            <Table
              caption="Gradebook: one row per student, one column per graded item"
              stackOnMobile
              stickyFirstColumn
            >
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  {inputs.assignments.map((a) => (
                    <TableHead key={a.id} numeric className="whitespace-nowrap">
                      {a.title}
                      <span className={SUB}>/{a.points_possible}</span>
                    </TableHead>
                  ))}
                  {inputs.quizzes.map((q) => (
                    <TableHead key={q.id} numeric className="whitespace-nowrap">
                      {q.title}
                      <span className={SUB}>quiz</span>
                    </TableHead>
                  ))}
                  {inputs.manualItems.map((m) => (
                    <TableHead key={m.id} className="whitespace-nowrap">
                      {m.title}
                      <span className={SUB}>manual /{m.points_possible}</span>
                    </TableHead>
                  ))}
                  {weighted &&
                    inputs.categories.map((c) => (
                      <TableHead key={c.id} numeric className="whitespace-nowrap">
                        {c.name}
                        <span className={SUB}>{c.weight}%</span>
                      </TableHead>
                    ))}
                  <TableHead numeric className="whitespace-nowrap">
                    {weighted ? "Course grade" : "Average"}
                  </TableHead>
                  <TableHead>Letter</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(enrollments ?? []).map((e) => {
                  const items = itemsFor(e.student_id);
                  const byId = new Map(items.map((i) => [i.id, i]));
                  const results = categoryResults(items, inputs.categories);
                  const grade = courseGrade(items, inputs.categories);
                  const name = e.profiles?.full_name ?? "Student";

                  return (
                    <TableRow key={e.student_id}>
                      <TableHead
                        scope="row"
                        className="h-13 whitespace-nowrap text-sm font-semibold normal-case tracking-normal text-foreground"
                      >
                        <span className="flex items-center gap-2.5">
                          <Avatar name={name} size="sm" className="max-sm:hidden" />
                          {name}
                        </span>
                      </TableHead>
                      {inputs.assignments.map((a) => {
                        const sub = subMap.get(key(a.id, e.student_id));
                        return (
                          <TableCell
                            key={a.id}
                            label={`${a.title} /${a.points_possible}`}
                            numeric
                            className={
                              sub?.score == null ? "text-muted-foreground" : ""
                            }
                          >
                            {sub?.score != null ? (
                              sub.score
                            ) : sub ? (
                              <Badge variant="warning">Ungraded</Badge>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                        );
                      })}
                      {inputs.quizzes.map((q) => {
                        const item = byId.get(q.id);
                        return (
                          <TableCell
                            key={q.id}
                            label={`${q.title} (quiz)`}
                            numeric
                            className={
                              item?.pct == null ? "text-muted-foreground" : ""
                            }
                          >
                            {fmtPct(item?.pct ?? null)}
                          </TableCell>
                        );
                      })}
                      {inputs.manualItems.map((m) => (
                        <TableCell
                          key={m.id}
                          label={`${m.title} /${m.points_possible}`}
                        >
                          <ManualGradeCell
                            courseId={courseId}
                            itemId={m.id}
                            studentId={e.student_id}
                            score={manualMap.get(key(m.id, e.student_id)) ?? null}
                            pointsPossible={Number(m.points_possible)}
                            label={`${m.title} for ${name}`}
                          />
                        </TableCell>
                      ))}
                      {weighted &&
                        inputs.categories.map((c) => {
                          const r = results.find((x) => x.id === c.id);
                          return (
                            <TableCell
                              key={c.id}
                              label={`${c.name} (${c.weight}%)`}
                              numeric
                              className={
                                r?.pct == null ? "text-muted-foreground" : ""
                              }
                            >
                              {fmtPct(r?.pct ?? null)}
                            </TableCell>
                          );
                        })}
                      <TableCell
                        label={weighted ? "Course grade" : "Average"}
                        numeric
                        className="font-semibold"
                      >
                        {fmtPct(grade)}
                      </TableCell>
                      <TableCell label="Letter">
                        {letterFor(grade, scale) ? (
                          <Badge variant="secondary">{letterFor(grade, scale)}</Badge>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </SaveStatusProvider>
        )}
      </CardContent>
    </Card>
    </div>
  );
}
