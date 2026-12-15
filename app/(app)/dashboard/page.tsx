// Page for `/dashboard`.
import Link from "next/link";
import { BookOpen, ChevronRight, Megaphone, Plus, UserCheck } from "lucide-react";
import { AnnouncementList } from "@/components/announcement-list";
import { ManagedContent } from "@/components/managed-content";
import { Badge } from "@/components/ui/badge";
import { NextClassCard, getNextClass } from "@/components/next-class-card";
import { loadLessonLocks } from "@/lib/pacing-server";
import { buttonVariants } from "@/components/ui/button";
import { Stat, StatRow } from "@/components/ui/stat";
import { courseStatusBadge } from "@/lib/course-status";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import {
  dashboardStaffCopy,
  dashboardStudentCopy,
} from "@/lib/managed-content/pages/dashboard";
import { createClient } from "@/lib/supabase/server";
import { teacherLine } from "@/lib/lecturer";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mc?: string; mcs?: string }>;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const { mc, mcs } = await searchParams;
  const editMode = mc === "edit";
  const supabase = await createClient();
  // View-as-student (ADR-004) applies app-wide, not just to course pages.
  const staff = isStaff(profile) && !(await viewingAsStudent());

  // Announcements feed (ADR-010): seminary-wide + every course the viewer can
  // read — RLS does the scoping, we just take the newest few.
  const { data: announcements } = await supabase
    .from("announcements")
    .select("*, author:member_directory(full_name), course:courses(title)")
    .order("created_at", { ascending: false })
    .limit(5);
  const announcementsCard = (
    <Card className="self-start">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-primary-ink" />
          Announcements
        </CardTitle>
        <CardDescription>Newest first</CardDescription>
      </CardHeader>
      <CardContent className="pt-2">
        <AnnouncementList
          announcements={announcements ?? []}
          emptyText="No announcements yet."
          compact
        />
      </CardContent>
    </Card>
  );
  // Eyebrow: today's date in the seminary's own time zone.
  const today = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "America/New_York",
  }).format(new Date());

  // Preview-as-student: an admin renders the staff tree, so the only way to
  // edit the student dashboard's copy is to ask for it explicitly. Dynamic
  // regions stay empty — this is a copy preview, not someone's real dashboard.
  if (editMode && mcs === "dashboard-student") {
    return (
      <ManagedContent
        slug="dashboard-student"
        path="/dashboard"
        edit
        subtree={dashboardStudentCopy()}
      />
    );
  }

  if (staff) {
    const [
      { data: courses },
      { count: pendingUsers },
      { count: appsToReview },
      { data: activeEnrollments },
    ] = await Promise.all([
      supabase
        .from("courses")
        .select("id, title, status, instructor_id, cohorts(name)")
        .order("sort_order")
        .order("created_at"),
      profile.role === "admin"
        ? supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending")
        : Promise.resolve({ count: null }),
      supabase
        .from("applications")
        .select("id", { count: "exact", head: true })
        .eq("status", "submitted")
        .is("deleted_at", null),
      supabase
        .from("enrollments")
        .select("course_id, student_id")
        .eq("status", "active"),
    ]);
    const studentsByCourse = new Map<string, number>();
    for (const e of activeEnrollments ?? []) {
      studentsByCourse.set(e.course_id, (studentsByCourse.get(e.course_id) ?? 0) + 1);
    }
    const activeStudents = new Set((activeEnrollments ?? []).map((e) => e.student_id)).size;

    const myCourses = courses ?? [];
    const nextClass = await getNextClass(
      supabase,
      myCourses
        .filter((c) => profile.role === "admin" || c.instructor_id === profile.id)
        .map((c) => c.id),
      { publishedOnly: false }
    );

    const pendingCard =
      profile.role === "admin" && (pendingUsers ?? 0) > 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-warning-ink/20 bg-warning-soft px-4 py-3 text-sm text-warning-ink">
          <UserCheck className="h-4 w-4 shrink-0" />
          <p className="min-w-0 flex-1">
            <strong className="font-bold">
              {pendingUsers} enrollment request{pendingUsers === 1 ? "" : "s"}
            </strong>{" "}
            {pendingUsers === 1 ? "is" : "are"} waiting for approval.
          </p>
          <Link
            href="/admin/users"
            className="focus-ring shrink-0 rounded-sm font-bold underline underline-offset-4"
          >
            Review →
          </Link>
        </div>
      ) : null;

    const published = myCourses.filter((c) => c.status === "published").length;
    const statsSlot = (
      <>
      <NextClassCard next={nextClass} />
      <StatRow>
        {profile.role === "admin" && (
          <Stat
            label="Awaiting approval"
            value={pendingUsers ?? 0}
            tone={(pendingUsers ?? 0) > 0 ? "warning" : "default"}
            sub={<StatLink href="/admin/users">Review users</StatLink>}
          />
        )}
        <Stat
          label="Applications to review"
          value={appsToReview ?? 0}
          sub={<StatLink href="/admin/applications">Open admissions</StatLink>}
        />
        <Stat
          label="Active students"
          value={activeStudents}
          sub={`across ${published} published course${published === 1 ? "" : "s"}`}
        />
        <Stat
          label="Courses"
          value={myCourses.length}
          sub={`${published} published · ${myCourses.length - published} not yet`}
        />
      </StatRow>
      </>
    );

    const staffCourseCards = myCourses.length === 0 ? null : (
      <ul className="flex flex-col">
        {myCourses.map((c) => {
          const badge = courseStatusBadge[c.status] ?? courseStatusBadge.draft;
          const students = studentsByCourse.get(c.id) ?? 0;
          return (
            <li key={c.id} className="border-t border-border">
              <Link
                href={`/courses/${c.id}`}
                className="focus-ring group flex items-center gap-3.5 px-6 py-3.5 transition-colors hover:bg-muted/60 focus-visible:outline-offset-[-2px]"
              >
                <CourseTile active={c.status === "published"} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{c.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[c.cohorts?.name, `${students} student${students === 1 ? "" : "s"}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Badge variant={badge.variant} dot>
                  {badge.label}
                </Badge>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          );
        })}
      </ul>
    );

    return (
      <ManagedContent
        slug="dashboard-staff"
        path="/dashboard"
        edit={editMode}
        subtree={dashboardStaffCopy({
          nameSlot: profile.full_name.split(" ")[0],
          dateSlot: today,
          roleSlot: `${
            profile.role === "admin" ? "Administrator" : "Instructor"
          } view`,
          actionsSlot:
            profile.role === "admin" ? (
              <>
                <Link
                  href="/admin/announcements"
                  className={buttonVariants({ variant: "outline" })}
                >
                  <Megaphone className="h-4 w-4" /> New announcement
                </Link>
                <Link href="/courses/new" className={buttonVariants()}>
                  <Plus className="h-4 w-4" /> New course
                </Link>
              </>
            ) : null,
          statsSlot,
          announcementsSlot: announcementsCard,
          pendingSlot: pendingCard,
          coursesListSlot: staffCourseCards,
          showCoursesEmpty: myCourses.length === 0,
        })}
      />
    );
  }

  // Student view
  const { data: allEnrollments } = await supabase
    .from("enrollments")
    .select(
      "course_id, tier, courses(id, title, description, lecturer_name, cohorts(name), profiles:member_directory!courses_instructor_id_fkey(full_name))"
    )
    .eq("student_id", profile.id)
    .eq("status", "active");
  // A null courses embed = the course is RLS-hidden (draft/archived) — don't
  // render ghost cards that link to a 404.
  const enrollments = (allEnrollments ?? []).filter((e) => e.courses);

  const courseIds = enrollments.map((e) => e.course_id);
  // Rolling starts (ADR-021): hide classes the student has not unlocked, and
  // treat due dates in paced courses as advisory (never "overdue").
  const { lockedLessonIds, pacedCourseIds } = await loadLessonLocks(
    supabase,
    profile.id,
    courseIds
  );
  const nextClass = await getNextClass(supabase, courseIds, {
    publishedOnly: true,
    excludeLessonIds: lockedLessonIds,
    excludeCourseIds: new Set(
      enrollments.filter((e) => e.tier === "recorded").map((e) => e.course_id)
    ),
  });
  const nowIso = new Date().toISOString();
  // Progress per course: visible lessons vs. this student's completions.
  const [{ data: courseLessons }, { data: myCompletions }] = courseIds.length
    ? await Promise.all([
        supabase
          .from("lessons")
          .select("id, course_id")
          .in("course_id", courseIds)
          .not("published_at", "is", null),
        supabase
          .from("lesson_completions")
          .select("lesson_id")
          .eq("student_id", profile.id),
      ])
    : [{ data: [] }, { data: [] }];
  const doneIds = new Set((myCompletions ?? []).map((c) => c.lesson_id));
  const progress = new Map<string, { total: number; done: number }>();
  for (const l of courseLessons ?? []) {
    const p = progress.get(l.course_id) ?? { total: 0, done: 0 };
    p.total += 1;
    if (doneIds.has(l.id)) p.done += 1;
    progress.set(l.course_id, p);
  }
  const { data: dueList } = courseIds.length
    ? await supabase
        .from("assignments")
        .select("id, title, due_at, course_id, courses(title)")
        .in("course_id", courseIds)
        .not("due_at", "is", null)
        .order("due_at")
    : { data: [] };
  const assignmentIds = (dueList ?? []).map((a) => a.id);
  const { data: mySubs } = assignmentIds.length
    ? await supabase
        .from("submissions")
        .select("assignment_id")
        .eq("student_id", profile.id)
        .in("assignment_id", assignmentIds)
    : { data: [] };
  const submitted = new Set((mySubs ?? []).map((s) => s.assignment_id));
  // Upcoming work, plus overdue work not yet turned in — late submissions
  // are allowed (rule 12), so the reminder must not vanish at the deadline.
  const dueSoon = (dueList ?? [])
    .filter(
      (a) =>
        (a.due_at as string) >= nowIso ||
        (!submitted.has(a.id) && !pacedCourseIds.has(a.course_id))
    )
    .slice(0, 5);

  const studentCourseCards =
    enrollments.length === 0 ? null : (
      <ul className="flex flex-col">
        {enrollments.map((e) => {
          const p = progress.get(e.course_id) ?? { total: 0, done: 0 };
          const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
          return (
            <li key={e.course_id} className="border-t border-border">
              <Link
                href={`/courses/${e.course_id}`}
                className="focus-ring group flex items-center gap-3.5 px-6 py-3.5 transition-colors hover:bg-muted/60 focus-visible:outline-offset-[-2px]"
              >
                <CourseTile active />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">
                    {e.courses?.title}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[
                      e.courses?.cohorts?.name,
                      teacherLine(
                        e.courses?.lecturer_name,
                        e.courses?.profiles?.full_name
                      ),
                      p.total
                        ? `${p.done} of ${p.total} lessons`
                        : "Watch online on your own schedule",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {p.total > 0 && (
                    <span className="mt-2 block h-1.5 max-w-64 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${pct}%` }}
                      />
                    </span>
                  )}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          );
        })}
      </ul>
    );

  const overdue = dueSoon.filter((a) => (a.due_at as string) < nowIso).length;
  const lessonTotals = [...progress.values()].reduce(
    (acc, p) => ({ total: acc.total + p.total, done: acc.done + p.done }),
    { total: 0, done: 0 }
  );
  const statsSlot = (
    <>
    <NextClassCard next={nextClass} />
    <StatRow>
      <Stat
        label="Enrolled courses"
        value={enrollments.length}
        sub={<StatLink href="/courses">View courses</StatLink>}
      />
      <Stat
        label="Lessons completed"
        value={
          lessonTotals.total ? (
            <>
              {lessonTotals.done}
              <span className="text-base font-bold text-muted-foreground">
                {" "}/ {lessonTotals.total}
              </span>
            </>
          ) : (
            "—"
          )
        }
        sub={lessonTotals.total ? "across your courses" : "no online lessons yet"}
      />
      <Stat
        label="Due soon"
        value={dueSoon.length - overdue}
        sub="assignments with a deadline ahead"
      />
      <Stat
        label="Overdue"
        value={overdue}
        tone={overdue > 0 ? "warning" : "default"}
        sub={overdue > 0 ? "late work is still accepted" : "you're all caught up"}
      />
    </StatRow>
    </>
  );

  const dueListSlot =
    dueSoon.length === 0 ? null : (
      <ul className="flex flex-col">
        {dueSoon.map((a) => {
          const late = (a.due_at as string) < nowIso;
          return (
            <li key={a.id} className="border-t border-border">
              <Link
                href={`/courses/${a.course_id}/assignments/${a.id}`}
                className="focus-ring flex items-center gap-3 px-6 py-3 text-sm transition-colors hover:bg-muted/60 focus-visible:outline-offset-[-2px]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{a.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {a.courses?.title}
                  </span>
                </span>
                <Badge variant={late ? "destructive" : "neutral"} dot>
                  {late ? "Overdue · " : ""}
                  {formatDateTime(a.due_at)}
                </Badge>
              </Link>
            </li>
          );
        })}
      </ul>
    );

  return (
    <ManagedContent
      slug="dashboard-student"
      path="/dashboard"
      edit={editMode}
      subtree={dashboardStudentCopy({
        nameSlot: profile.full_name.split(" ")[0],
        dateSlot: today,
        statsSlot,
        announcementsSlot: announcementsCard,
        coursesListSlot: studentCourseCards,
        showCoursesEmpty: enrollments.length === 0,
        dueListSlot,
        showDueEmpty: dueSoon.length === 0,
      })}
    />
  );
}

function StatLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <Link
      href={href}
      className="focus-ring rounded-sm font-semibold text-primary-ink underline decoration-primary-ink/30 underline-offset-4 hover:decoration-primary-ink"
    >
      {children}
    </Link>
  );
}

function CourseTile({ active }: { active: boolean }): React.ReactElement {
  return (
    <span
      aria-hidden
      className={
        active
          ? "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink"
          : "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
      }
    >
      <BookOpen className="h-4 w-4" />
    </span>
  );
}
