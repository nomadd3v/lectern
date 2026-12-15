// Layout for `/courses/[courseId]/manage`.
import { Badge } from "@/components/ui/badge";
import { ManageNav } from "@/components/manage-nav";
import { courseStatusBadge } from "@/lib/course-status";
import { requireCourseInstructor } from "@/lib/auth";


export default async function ManageLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const { course } = await requireCourseInstructor(courseId);
  const badge = courseStatusBadge[course.status] ?? courseStatusBadge.draft;

  return (
    <div className="flex flex-col gap-4">
      {/* The course layout above already paints the page's h1 (course
          title); this is the manage sub-heading, not a second h1. */}
      <div className="flex flex-wrap items-center gap-3">
        <p className="eyebrow">Manage</p>
        <h2 className="sr-only">Manage {course.title}</h2>
        <Badge variant={badge.variant}>{badge.label}</Badge>
      </div>
      <ManageNav courseId={courseId} />
      {children}
    </div>
  );
}
