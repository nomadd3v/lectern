// Page for `/courses/[courseId]`.
import { isStreamConfigured } from "@/lib/video";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, Check, ChevronRight, Lock, Megaphone } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { AnnouncementList } from "@/components/announcement-list";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { NextClassCard, getNextClass } from "@/components/next-class-card";
import { formatDateOnly } from "@/lib/utils";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatPacingDate, isPaced, lessonAccess, pacingSummary, todayEastern } from "@/lib/pacing";
import { loadLessonLocks } from "@/lib/pacing-server";
import { applyEntitlement } from "@/lib/entitlement";
import { loadEntitlements } from "@/lib/entitlement-server";

export const metadata = { title: "Course" };

export default async function CourseHomePage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  const [
    { data: course },
    { data: lessons },
    { data: completions },
    { data: announcements },
    { data: enrollment },
  ] = await Promise.all([
    supabase
      .from("courses")
      .select("id, description, starts_on, ends_on")
      .eq("id", courseId)
      .maybeSingle(),
    supabase
      .from("lessons")
      .select("id, title, section_title, sort_order, recording_url, stream_video_uid, published_at")
      .eq("course_id", courseId)
      .order("sort_order"),
    supabase
      .from("lesson_completions")
      .select("lesson_id")
      .eq("student_id", profile.id),
    supabase
      .from("announcements")
      .select("*, author:member_directory(full_name)")
      .eq("course_id", courseId)
      .order("created_at", { ascending: false })
      .limit(3),
    supabase
      .from("enrollments")
      .select("status, start_on, pace, completed_at, tier")
      .eq("course_id", courseId)
      .eq("student_id", profile.id)
      .or("status.eq.active,completed_at.not.is.null")
      .maybeSingle(),
  ]);
  if (!course) notFound();

  const student = !isStaff(profile) || (await viewingAsStudent());
  // RLS already hides drafts from real students; this filter makes
  // view-as-student faithful for staff (same as quizzes, ADR-009).
  const lessonList = (lessons ?? []).filter((l) => !student || l.published_at);
  const done = new Set((completions ?? []).map((c) => c.lesson_id));
  const total = lessonList.length;
  const doneCount = lessonList.filter((l) => done.has(l.id)).length;
  // Catalog preview (migration 033): no enrollment, so there is no lesson
  // list to show — the layout already explains why, and Resources carries
  // the syllabus.
  const catalogOnly = !isStaff(profile) && !enrollment;

  // Rolling starts (ADR-021). Staff and view-as-student have no (or ignore the)
  // enrollment pacing, so they see every lesson; a completed student keeps all.
  const pacing =
    student && enrollment && !enrollment.completed_at && isPaced(enrollment)
      ? enrollment
      : null;
  const today = todayEastern();
  // Payment lock (installments open four weeks at a time) combined with the date lock.
  // Staff, view-as-student and completed (alumni) enrolments are never payment-locked.
  const payLocked =
    student && enrollment && !enrollment.completed_at
      ? ((await loadEntitlements(supabase, profile.id, [courseId])).get(courseId) ?? Infinity)
      : Infinity;
  const lessonIds = lessonList.map((l) => l.id);
  const access = applyEntitlement(lessonAccess(pacing, lessonIds, today), lessonIds, payLocked);
  const pacingLine = pacing ? pacingSummary(pacing, lessonList.length, today) : null;

  const nextClass = catalogOnly || (student && enrollment?.tier === "recorded")
    ? null
    : await getNextClass(supabase, [courseId], {
        publishedOnly: student,
        excludeLessonIds:
          pacing || payLocked !== Infinity
            ? (await loadLessonLocks(supabase, profile.id, [courseId])).lockedLessonIds
            : undefined,
      });
  const dateRange =
    course.starts_on || course.ends_on
      ? [
          course.starts_on ? `Starts ${formatDateOnly(course.starts_on)}` : null,
          course.ends_on ? `ends ${formatDateOnly(course.ends_on)}` : null,
        ]
          .filter(Boolean)
          .join(", ")
      : null;

  // Numbering skips nothing: lesson N is the Nth row, whatever its section.
  const firstUndone = student
    ? lessonList.find((l) => !done.has(l.id) && !access.get(l.id)?.locked)
    : undefined;

  const aboutCard = course.description || dateRange ? (
    <Card>
      <CardHeader>
        <CardTitle>About this course</CardTitle>
      </CardHeader>
      <CardContent className="text-[14.5px] leading-relaxed text-foreground-soft">
        {dateRange && <p className="mb-2 font-semibold">{dateRange}</p>}
        {course.description && <Markdown>{course.description}</Markdown>}
      </CardContent>
    </Card>
  ) : null;

  const announcementsCard =
    (announcements ?? []).length > 0 ? (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-primary-ink" />
            Announcements
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-2">
          <AnnouncementList announcements={announcements ?? []} compact />
        </CardContent>
      </Card>
    ) : null;

  return (
    <div
      className={
        catalogOnly
          ? "flex max-w-3xl flex-col gap-6"
          : "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]"
      }
    >
      {!catalogOnly && (
        <div className="flex min-w-0 flex-col gap-6">
        <NextClassCard next={nextClass} showCourse={false} />
        <Card className="min-w-0">
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <CardTitle>Lessons</CardTitle>
              <p className="text-[13.5px] text-muted-foreground">
                {total === 0
                  ? "Recordings and class materials are posted here"
                  : `${total} lesson${total === 1 ? "" : "s"}`}
              </p>
              {pacingLine && (
                <p className="text-[13.5px] font-semibold text-primary-ink">{pacingLine}</p>
              )}
            </div>
            {student && total > 0 && (
              <div className="flex min-w-32 flex-col items-end gap-1.5">
                <span className="text-xs font-semibold text-muted-foreground">
                  {doneCount} of {total} complete
                </span>
                <span className="block h-2 w-32 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${Math.round((doneCount / total) * 100)}%` }}
                  />
                </span>
              </div>
            )}
          </CardHeader>
          <CardContent className="px-0 pb-3 pt-3">
            {total === 0 ? (
              <EmptyState
                icon={BookOpen}
                title="No online lessons yet"
                body="Lessons and class recordings are posted here after each class. Check Resources for the syllabus and reading."
                className="border-t border-border py-8"
              />
            ) : (
              <ol className="flex flex-col">
                {lessonList.map((lesson, i) => {
                  const isDone = student && done.has(lesson.id);
                  const isNext = firstUndone?.id === lesson.id;
                  const lock = access.get(lesson.id);
                  const locked = Boolean(lock?.locked);
                  return (
                    <li key={lesson.id}>
                      {lesson.section_title && (
                        <p className="mt-2 border-t border-border px-6 pb-1 pt-4 text-[11.5px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                          {lesson.section_title}
                        </p>
                      )}
                      {locked ? (
                        <div
                          aria-disabled="true"
                          className="flex items-center gap-3.5 border-t border-border px-6 py-3 text-[15px] text-muted-foreground"
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted">
                            <Lock className="h-3.5 w-3.5" />
                            <span className="sr-only">Locked:</span>
                          </span>
                          <span className="min-w-0 flex-1 font-medium">{lesson.title}</span>
                          <span className="text-xs font-semibold">
                            {lock?.lockedBy === "payment"
                              ? "Opens with your next payment"
                              : `Unlocks ${lock?.unlocksOn ? formatPacingDate(lock.unlocksOn) : ""}`}
                          </span>
                        </div>
                      ) : (
                      <Link
                        href={`/courses/${courseId}/lessons/${lesson.id}`}
                        className={
                          "focus-ring group mx-3 my-1 flex items-center gap-3.5 rounded-[16px] px-3 py-2.5 text-[15px] transition-colors hover:bg-muted focus-visible:outline-offset-[-2px]" +
                          (isNext ? " bg-primary-soft outline-2 outline-primary hover:bg-primary-soft" : "")
                        }
                      >
                        {isDone ? (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-success-soft text-success-ink">
                            <Check className="h-4 w-4" strokeWidth={3} />
                            <span className="sr-only">Completed:</span>
                          </span>
                        ) : (
                          <span
                            className={
                              isNext
                                ? "flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-primary text-[13px] font-bold text-white"
                                : "flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-muted text-[13px] font-bold text-muted-foreground"
                            }
                          >
                            {i + 1}
                          </span>
                        )}
                        <span
                          className={
                            isNext
                              ? "min-w-0 flex-1 font-semibold text-primary-ink"
                              : "min-w-0 flex-1 font-medium"
                          }
                        >
                          {lesson.title}
                        </span>
                        {isNext && (
                          <span className="text-xs font-semibold text-primary-ink max-sm:hidden">
                            Up next
                          </span>
                        )}
                        {(lesson.recording_url || (isStreamConfigured() && lesson.stream_video_uid)) && (
                          <Badge variant="success" dot>
                            Recording available
                          </Badge>
                        )}
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                      </Link>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
        </div>
      )}

      {(aboutCard || announcementsCard) && (
        <div className="flex min-w-0 flex-col gap-6">
          {aboutCard}
          {announcementsCard}
        </div>
      )}
    </div>
  );
}
