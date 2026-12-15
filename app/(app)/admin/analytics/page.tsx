// Page for `/admin/analytics`.
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { bestQuizPct, fmtPct } from "@/lib/grades";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { AttributionSection, parseWindow } from "./attribution-section";

export const metadata = { title: "Analytics" };

function Stat({ label, value }: { label: string; value: string }): React.ReactElement {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-2xl font-bold">{value}</p>
        <p className="text-sm text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}): Promise<React.ReactElement> {
  await requireAdmin();
  const { window: windowParam } = await searchParams;
  const supabase = await createClient();

  const [
    { data: profiles },
    { data: courses },
    { data: enrollments },
    { data: lessons },
    { data: completions },
    { data: assignments },
    { data: submissions },
    { data: quizzes },
    { data: attempts },
  ] = await Promise.all([
    supabase.from("profiles").select("id, role, status"),
    supabase.from("courses").select("id, title, status"),
    supabase.from("enrollments").select("course_id, student_id, status, completed_at"),
    supabase.from("lessons").select("id, course_id, published_at"),
    supabase.from("lesson_completions").select("lesson_id, student_id"),
    supabase.from("assignments").select("id, course_id"),
    supabase.from("submissions").select("assignment_id, student_id, score"),
    supabase.from("quizzes").select("id, course_id"),
    supabase.from("quiz_attempts").select("quiz_id, student_id, score, total"),
  ]);

  const members = profiles ?? [];
  const pendingUsers = members.filter((p) => p.status === "pending").length;
  const students = members.filter(
    (p) => p.role === "student" && p.status === "approved"
  ).length;

  const active = (enrollments ?? []).filter((e) => e.status === "active");
  const completedCount = active.filter((e) => e.completed_at != null).length;

  // Analytics count enrolled students only (ADR-005): staff self-test rows
  // (ADR-004) must never skew the numbers.
  const enrolledByCourse = new Map<string, Set<string>>();
  for (const e of active) {
    if (!enrolledByCourse.has(e.course_id)) {
      enrolledByCourse.set(e.course_id, new Set());
    }
    enrolledByCourse.get(e.course_id)?.add(e.student_id);
  }

  // Draft lessons are invisible to students, so they belong in neither the
  // completion denominator nor the numerator (QA 2026-07-19: drafts inflated
  // lessonSlots and depressed every course's completion rate).
  const lessonsByCourse = new Map<string, string[]>();
  const courseOfLesson = new Map<string, string>();
  for (const l of lessons ?? []) {
    if (l.published_at == null) continue;
    lessonsByCourse.set(l.course_id, [
      ...(lessonsByCourse.get(l.course_id) ?? []),
      l.id,
    ]);
    courseOfLesson.set(l.id, l.course_id);
  }
  const courseOfAssignment = new Map(
    (assignments ?? []).map((a) => [a.id, a.course_id])
  );
  const courseOfQuiz = new Map((quizzes ?? []).map((q) => [q.id, q.course_id]));

  const pendingGrading = (submissions ?? []).filter((s) => {
    const courseId = courseOfAssignment.get(s.assignment_id);
    return (
      s.score == null &&
      courseId != null &&
      enrolledByCourse.get(courseId)?.has(s.student_id)
    );
  }).length;

  const rows = (courses ?? []).map((c) => {
    const enrolled = enrolledByCourse.get(c.id) ?? new Set<string>();
    const isEnrolled = (studentId: string): boolean => enrolled.has(studentId);

    const courseLessons = lessonsByCourse.get(c.id) ?? [];
    const lessonSlots = courseLessons.length * enrolled.size;
    const lessonDone = (completions ?? []).filter(
      (lc) =>
        courseOfLesson.get(lc.lesson_id) === c.id && isEnrolled(lc.student_id)
    ).length;

    const courseSubs = (submissions ?? []).filter(
      (s) =>
        courseOfAssignment.get(s.assignment_id) === c.id &&
        isEnrolled(s.student_id)
    );

    const courseAttempts = (attempts ?? []).filter(
      (a) => courseOfQuiz.get(a.quiz_id) === c.id && isEnrolled(a.student_id)
    );
    // Average of each enrolled student's best attempt per quiz.
    const bestPcts: number[] = [];
    for (const quizId of (quizzes ?? [])
      .filter((q) => q.course_id === c.id)
      .map((q) => q.id)) {
      for (const studentId of enrolled) {
        const mine = courseAttempts.filter(
          (a) => a.quiz_id === quizId && a.student_id === studentId
        );
        const best = bestQuizPct(mine);
        if (best != null) bestPcts.push(best);
      }
    }
    const avgQuiz =
      bestPcts.length > 0
        ? bestPcts.reduce((s, p) => s + p, 0) / bestPcts.length
        : null;

    return {
      id: c.id,
      title: c.title,
      status: c.status,
      enrolled: enrolled.size,
      lessonRate: lessonSlots > 0 ? lessonDone / lessonSlots : null,
      avgQuiz,
      submissions: courseSubs.length,
    };
  });

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        kicker="Admin"
        title="Analytics"
        lede="Enrollment and engagement across the seminary. Staff test activity is excluded — only enrolled students count."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Approved students" value={String(students)} />
        <Stat label="Pending approvals" value={String(pendingUsers)} />
        <Stat label="Active enrollments" value={String(active.length)} />
        <Stat label="Courses completed" value={String(completedCount)} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Courses" value={String((courses ?? []).length)} />
        <Stat
          label="Published courses"
          value={String((courses ?? []).filter((c) => c.status === "published").length)}
        />
        <Stat label="Submissions awaiting grade" value={String(pendingGrading)} />
        <Stat
          label="Quiz attempts (students)"
          value={String(
            (attempts ?? []).filter((a) =>
              enrolledByCourse.get(courseOfQuiz.get(a.quiz_id) ?? "")?.has(a.student_id)
            ).length
          )}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Per course</CardTitle>
          <CardDescription>
            Lesson completion is completed-lesson slots over enrolled × lessons;
            quiz average is each student&apos;s best attempt.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Course</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Enrolled</TableHead>
                <TableHead>Lesson completion</TableHead>
                <TableHead>Avg quiz</TableHead>
                <TableHead>Submissions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.title}</TableCell>
                  <TableCell>{r.status}</TableCell>
                  <TableCell>{r.enrolled}</TableCell>
                  <TableCell>{fmtPct(r.lessonRate)}</TableCell>
                  <TableCell>{fmtPct(r.avgQuiz)}</TableCell>
                  <TableCell>{r.submissions}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <AttributionSection window={parseWindow(windowParam)} />
    </div>
  );
}
