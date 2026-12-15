// Layout for `/courses/[courseId]`.
import { notFound } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, Info } from "lucide-react";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { CourseNav } from "@/components/course-nav";
import { courseStatusBadge } from "@/lib/course-status";
import { enterStudentView, exitStudentView } from "@/lib/actions/view-mode";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { lecturerParts } from "@/lib/lecturer";
import { PageHeader } from "@/components/page-header";

export default async function CourseLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  // RLS decides visibility: null here means no access (or no such course).
  const { data: course } = await supabase
    .from("courses")
    .select(
      "id, title, status, instructor_id, lecturer_name, cohorts(name), profiles:member_directory!courses_instructor_id_fkey(full_name)"
    )
    .eq("id", courseId)
    .maybeSingle();
  if (!course) notFound();

  const lecturer = lecturerParts(
    course.lecturer_name,
    course.profiles?.full_name
  );
  const realStaff = isStaff(profile);
  const studentView = realStaff && (await viewingAsStudent());

  // Catalog browsing (migration 033): an approved member can open any
  // published course to read its syllabus without being enrolled. The
  // classroom tabs would all be empty for them, so hide them and say why.
  const { data: enrollment } = await supabase
    .from("enrollments")
    .select("status")
    .eq("course_id", courseId)
    .eq("student_id", profile.id)
    .or("status.eq.active,completed_at.not.is.null")
    .maybeSingle();
  const catalogOnly = !realStaff && !enrollment;
  const canManage =
    !studentView &&
    (profile.role === "admin" ||
      (profile.role === "instructor" && course.instructor_id === profile.id));

  return (
    <div className="flex flex-col gap-6">
      {studentView && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-ink/20 bg-warning-soft px-4 py-2.5 text-sm text-warning-ink">
          <span>
            Viewing as a student — staff tools are hidden, and quiz attempts,
            submissions, and completions you make here are real test data
            (never shown in the gradebook).
          </span>
          <form action={exitStudentView}>
            <input type="hidden" name="returnTo" value={`/courses/${courseId}`} />
            <Button size="sm" variant="outline" type="submit">
              <EyeOff className="h-4 w-4" />
              Exit student view
            </Button>
          </form>
        </div>
      )}
      <div>
        {/* Daybreak course hero: lavender panel with the signature cut corner */}
        <div className="rounded-[24px] rounded-bl-[64px] bg-primary-soft px-5 pb-5 pt-4 sm:px-7 sm:pt-5">
        <PageHeader
          breadcrumb={
            <Breadcrumb
              items={[{ label: "Courses", href: "/courses" }, { label: course.title }]}
            />
          }
          kicker={
            [
              course.cohorts?.name,
              course.lecturer_name
                ? undefined
                : course.profiles?.full_name,
            ]
              .filter(Boolean)
              .join(" · ") || "Course"
          }
          lede={
            lecturer && (
              <span className="flex flex-col gap-0.5 text-sm sm:flex-row sm:gap-x-4">
                <span>
                  <span className="font-semibold">Recorded lectures:</span>{" "}
                  {lecturer.lecturer}
                </span>
                <span>
                  <span className="font-semibold">
                    Instructor (questions &amp; grading):
                  </span>{" "}
                  {lecturer.instructor}
                </span>
              </span>
            )
          }
          title={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {course.title}
              {realStaff && !studentView && (
                <Badge
                  dot
                  className="align-middle font-sans"
                  variant={
                    (courseStatusBadge[course.status] ?? courseStatusBadge.draft)
                      .variant
                  }
                >
                  {(courseStatusBadge[course.status] ?? courseStatusBadge.draft)
                    .label}
                </Badge>
              )}
            </span>
          }
          actions={
            realStaff &&
            !studentView && (
              <>
                <form action={enterStudentView}>
                  <input type="hidden" name="returnTo" value={`/courses/${courseId}`} />
                  <Button variant="outline" type="submit">
                    <Eye className="h-4 w-4" />
                    View as student
                  </Button>
                </form>
                {canManage && (
                  <Link
                    href={`/courses/${courseId}/manage`}
                    className={buttonVariants({ variant: "outline" })}
                  >
                    Manage course
                  </Link>
                )}
              </>
            )
          }
        />
        </div>
        <CourseNav
          courseId={course.id}
          canManage={canManage}
          catalogOnly={catalogOnly}
        />
      </div>
      {catalogOnly && (
        <div className="flex items-start gap-2.5 rounded-xl border border-info-ink/15 bg-info-soft px-4 py-3 text-sm text-info-ink">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
          You&rsquo;re not enrolled in this course — this is a preview. The
          syllabus and reading list are under{" "}
          <strong className="font-bold">Resources</strong>. Contact the
          seminary office if you&rsquo;d like to take it.
          </p>
        </div>
      )}
      {children}
    </div>
  );
}
