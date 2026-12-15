// Page for `/courses/[courseId]/manage`.
import Link from "next/link";
import { PublishCourse } from "@/components/publish-course";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { type ChecklistItem, SetupChecklist } from "@/components/setup-checklist";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Course home" };

const LESSON_CONTENT_MIN_LENGTH = 20;
const DESCRIPTION_MIN_LENGTH = 10;

const visibilityCopy: Record<
  string,
  { label: string; variant: BadgeProps["variant"] }
> = {
  draft: { label: "Hidden from students — go live when ready", variant: "outline" },
  published: { label: "Live for enrolled students", variant: "success" },
  archived: { label: "Archived — alumni keep read-only access", variant: "secondary" },
};

function CountCard({
  label,
  count,
  href,
}: {
  label: string;
  count: number;
  href: string;
}): React.ReactElement {
  return (
    <Link href={href}>
      <Card className="transition-colors hover:bg-muted/50">
        <CardContent className="p-4">
          <p className="text-2xl font-semibold">{count}</p>
          <p className="text-xs text-muted-foreground">{label}</p>
        </CardContent>
      </Card>
    </Link>
  );
}

export default async function CourseHomePage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const { course } = await requireCourseInstructor(courseId);
  const supabase = await createClient();

  const [
    { data: lessons },
    { count: assignmentsCount },
    { count: quizzesCount },
    { count: resourcesCount },
    { count: studentsCount },
  ] = await Promise.all([
    supabase
      .from("lessons")
      .select("id, title, content_md")
      .eq("course_id", courseId)
      .order("sort_order"),
    supabase
      .from("assignments")
      .select("id", { count: "exact", head: true })
      .eq("course_id", courseId),
    supabase
      .from("quizzes")
      .select("id", { count: "exact", head: true })
      .eq("course_id", courseId),
    supabase
      .from("course_resources")
      .select("id", { count: "exact", head: true })
      .eq("course_id", courseId),
    supabase
      .from("enrollments")
      .select("id", { count: "exact", head: true })
      .eq("course_id", courseId)
      .eq("status", "active"),
  ]);

  // Preflight for the Go-Live dialog: which quizzes (if any) have zero
  // questions. Small per-course dataset, so a plain in-JS count is simpler
  // and better-typed than an embedded aggregate select.
  const { data: quizzesForPreflight } = await supabase
    .from("quizzes")
    .select("id, title")
    .eq("course_id", courseId);
  const quizIds = (quizzesForPreflight ?? []).map((q) => q.id);
  const { data: questionsForPreflight } = quizIds.length
    ? await supabase.from("quiz_questions").select("id, quiz_id").in("quiz_id", quizIds)
    : { data: [] as { id: string; quiz_id: string }[] };
  const questionCountByQuiz = new Map<string, number>();
  for (const q of questionsForPreflight ?? []) {
    questionCountByQuiz.set(q.quiz_id, (questionCountByQuiz.get(q.quiz_id) ?? 0) + 1);
  }
  const emptyQuizTitles = (quizzesForPreflight ?? [])
    .filter((q) => !questionCountByQuiz.get(q.id))
    .map((q) => q.title);

  const lessonList = lessons ?? [];
  const hasDescription = course.description.trim().length > DESCRIPTION_MIN_LENGTH;
  const hasLesson = lessonList.length > 0;
  const hasContent = lessonList.some(
    (l) => l.content_md.trim().length > LESSON_CONTENT_MIN_LENGTH
  );
  const hasAssignmentOrQuiz = (assignmentsCount ?? 0) + (quizzesCount ?? 0) > 0;
  const hasStudents = (studentsCount ?? 0) > 0;
  const isPublished = course.status === "published";

  const items: ChecklistItem[] = [
    {
      key: "description",
      label: "Describe your course",
      sub: "A title and short description students see on the course card",
      done: hasDescription,
      href: `/courses/${courseId}/manage/settings`,
    },
    {
      key: "lesson",
      label: "Add your first lesson",
      sub: "At least one lesson on the outline",
      done: hasLesson,
      // The composer instant-creates from the lessons list's "New lesson"
      // button (no standalone /new form page since the composer) — deep-link there.
      href: `/courses/${courseId}/manage/lessons`,
    },
    {
      key: "content",
      label: "Add lesson content",
      sub: "Write it up or attach materials so students have something to read",
      done: hasContent,
      href: `/courses/${courseId}/manage/lessons`,
    },
    {
      key: "assessment",
      label: "Add a quiz or assignment",
      sub: "Optional, but most courses have one",
      done: hasAssignmentOrQuiz,
      optional: true,
      href: `/courses/${courseId}/manage/quizzes`,
    },
    {
      key: "enroll",
      label: "Enroll your students",
      sub: "Students can't enroll themselves",
      done: hasStudents,
      href: `/courses/${courseId}/manage/roster`,
    },
    {
      key: "live",
      label: "Go live",
      sub: "Make the course visible to enrolled students",
      done: isPublished,
    },
  ];

  const visibility = visibilityCopy[course.status] ?? visibilityCopy.draft;

  return (
    <div className="flex flex-col gap-6">
      <Badge variant={visibility.variant} className="w-fit">
        {visibility.label}
      </Badge>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
        <SetupChecklist
          items={items}
          goLiveSlot={
            <PublishCourse
              courseId={courseId}
              courseTitle={course.title}
              lessonsCount={lessonList.length}
              emptyQuizTitles={emptyQuizTitles}
              studentsEnrolled={studentsCount ?? 0}
            />
          }
        />

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Course outline</CardTitle>
              <CardDescription>
                {lessonList.length === 0
                  ? "No lessons yet"
                  : `${lessonList.length} lesson${lessonList.length === 1 ? "" : "s"}`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {lessonList.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No lessons yet.{" "}
                  <Link
                    href={`/courses/${courseId}/manage/lessons`}
                    className="underline underline-offset-2"
                  >
                    Add the first one
                  </Link>
                  .
                </p>
              ) : (
                <ol className="flex flex-col divide-y divide-border">
                  {lessonList.slice(0, 8).map((l, i) => (
                    <li key={l.id} className="flex items-center gap-2 py-2 text-sm">
                      <span className="w-6 text-right text-xs text-muted-foreground">
                        {i + 1}.
                      </span>
                      <span className="min-w-0 flex-1 truncate">{l.title}</span>
                    </li>
                  ))}
                  {lessonList.length > 8 && (
                    <li className="py-2 text-center text-xs text-muted-foreground">
                      + {lessonList.length - 8} more
                    </li>
                  )}
                </ol>
              )}
              <div className="mt-4 flex justify-end">
                <Link href={`/courses/${courseId}/manage/lessons`}>
                  <Button variant="outline" size="sm">
                    View all lessons
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <CountCard
              label="Lessons"
              count={lessonList.length}
              href={`/courses/${courseId}/manage/lessons`}
            />
            <CountCard
              label="Assignments"
              count={assignmentsCount ?? 0}
              href={`/courses/${courseId}/manage/assignments`}
            />
            <CountCard
              label="Quizzes"
              count={quizzesCount ?? 0}
              href={`/courses/${courseId}/manage/quizzes`}
            />
            <CountCard
              label="Resources"
              count={resourcesCount ?? 0}
              href={`/courses/${courseId}/manage/resources`}
            />
            <CountCard
              label="Students"
              count={studentsCount ?? 0}
              href={`/courses/${courseId}/manage/roster`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
