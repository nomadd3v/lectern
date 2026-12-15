// Page for `/grades`.
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ManagedContent } from "@/components/managed-content";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { getGradeScale } from "@/lib/grade-scale";
import { courseGrade, fmtGrade } from "@/lib/grades";
import {
  gradesStaffCopy,
  gradesStudentCopy,
} from "@/lib/managed-content/pages/grades";
import { studentCourseGrades } from "@/lib/student-grades";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "My grades" };

export default async function GradesPage({
  searchParams,
}: {
  searchParams: Promise<{ mc?: string; mcs?: string }>;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const { mc, mcs } = await searchParams;
  const editMode = mc === "edit";
  const supabase = await createClient();

  // Preview-as-student: staff render the staff tree, so editing the student
  // copy has to be asked for explicitly (dynamic regions stay empty).
  if (editMode && mcs === "grades-student") {
    return (
      <ManagedContent
        slug="grades-student"
        path="/grades"
        edit
        subtree={gradesStudentCopy()}
      />
    );
  }

  if (isStaff(profile) && !(await viewingAsStudent())) {
    return (
      <ManagedContent
        slug="grades-staff"
        path="/grades"
        edit={editMode}
        subtree={gradesStaffCopy()}
      />
    );
  }

  const { data: enrollments } = await supabase
    .from("enrollments")
    .select("course_id, courses(title)")
    .eq("student_id", profile.id)
    .eq("status", "active");

  // A null courses embed = the course is RLS-hidden (draft/archived and not
  // completed) — skip it rather than render a ghost "Course · 0 of 0" card.
  const scale = await getGradeScale();
  const courses = await Promise.all(
    (enrollments ?? [])
      .filter((e) => e.courses)
      .map(async (e) => {
        const { items, categories } = await studentCourseGrades(
          e.course_id,
          profile.id
        );
        return {
          courseId: e.course_id,
          title: e.courses?.title ?? "Course",
          items,
          categories,
        };
      })
  );

  const listSlot =
    courses.length === 0 ? null : (
      <Card>
        <CardHeader>
          <CardTitle>Courses</CardTitle>
          <CardDescription>
            Course grade is the average of graded work; quizzes count your best attempt.
          </CardDescription>
        </CardHeader>
        <ul className="mt-3 flex flex-col">
          {courses.map((course) => {
            const graded = course.items.filter((i) => i.pct != null).length;
            return (
              <li key={course.courseId} className="border-t border-border">
                <Link
                  href={`/courses/${course.courseId}/grades`}
                  className="focus-ring group flex items-center gap-4 px-6 py-4 transition-colors hover:bg-muted/60 focus-visible:outline-offset-[-2px]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold group-hover:text-primary-ink">
                      {course.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {graded} of {course.items.length} item
                      {course.items.length === 1 ? "" : "s"} graded
                    </span>
                  </span>
                  <span className="font-display text-xl font-black tabular-nums text-primary-ink">
                    {fmtGrade(courseGrade(course.items, course.categories), scale)}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    );

  return (
    <ManagedContent
      slug="grades-student"
      path="/grades"
      edit={editMode}
      subtree={gradesStudentCopy({
        showEmpty: courses.length === 0,
        listSlot,
      })}
    />
  );
}
