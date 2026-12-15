// Page for `/courses`.
import { plainExcerpt } from "@/lib/markdown-text";
import Link from "next/link";
import { ManagedContent } from "@/components/managed-content";
import { Badge } from "@/components/ui/badge";
import { ArrowRight } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { courseStatusBadge } from "@/lib/course-status";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { coursesIndexCopy } from "@/lib/managed-content/pages/courses";
import { createClient } from "@/lib/supabase/server";
import { teacherLine } from "@/lib/lecturer";

export const metadata = { title: "Courses" };

export default async function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ mc?: string }>;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const { mc } = await searchParams;
  const supabase = await createClient();
  const studentView = isStaff(profile) && (await viewingAsStudent());
  const staff = isStaff(profile) && !studentView;

  // RLS scopes this: staff see all courses, members see every published
  // course (migration 033 — the catalog) plus any they completed.
  const { data } = await supabase
    .from("courses")
    .select(
      "id, title, description, status, instructor_id, lecturer_name, profiles:member_directory!courses_instructor_id_fkey(full_name), cohorts(name, sort_order, starts_on, ends_on)"
    )
    .order("sort_order")
    .order("created_at");
  let courses = data ?? [];

  // Which of these the viewer is actually in — the rest are catalog entries
  // they may browse but not take.
  const { data: myEnrollments } = await supabase
    .from("enrollments")
    .select("course_id")
    .eq("student_id", profile.id)
    .or("status.eq.active,completed_at.not.is.null");
  const mine = new Set((myEnrollments ?? []).map((e) => e.course_id));

  // View-as-student (ADR-004): RLS still returns everything for real staff,
  // so mimic the student scope — every published course.
  if (studentView) {
    courses = courses.filter((c) => c.status === "published");
  }

  // Group by cohort/term; terms follow cohorts.sort_order (admin-set), then
  // name; unassigned courses render last without a header.
  const groups = new Map<string, typeof courses>();
  const cohortSort = new Map<string, number>();
  for (const c of courses) {
    const key = c.cohorts?.name ?? "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(c);
    if (c.cohorts) cohortSort.set(key, c.cohorts.sort_order ?? 0);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => {
    if (a === "") return 1;
    if (b === "") return -1;
    return (
      (cohortSort.get(a) ?? 0) - (cohortSort.get(b) ?? 0) ||
      a.localeCompare(b)
    );
  });

  const cohortDates = new Map<string, string>();
  for (const c of courses) {
    if (c.cohorts && !cohortDates.has(c.cohorts.name)) {
      cohortDates.set(c.cohorts.name, termRange(c.cohorts.starts_on, c.cohorts.ends_on));
    }
  }

  const listSlot =
    (courses ?? []).length === 0 ? null : (
      <div className="flex flex-col gap-8">
        {ordered.map(([cohortName, group]) => (
          <section
            key={cohortName || "unassigned"}
            className="flex flex-col gap-3.5"
            aria-label={cohortName || "Other courses"}
          >
            {(cohortName || ordered.length > 1) && (
            <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-display text-[15px] font-black uppercase tracking-[0.02em]">
                {cohortName || "Other courses"}
              </span>
              {cohortDates.get(cohortName) && (
                <span className="text-xs text-muted-foreground">
                  {cohortDates.get(cohortName)}
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                · {group.length} course{group.length === 1 ? "" : "s"}
              </span>
            </h2>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
              {group.map((c) => {
                const badge = courseStatusBadge[c.status] ?? courseStatusBadge.draft;
                const enrolled = mine.has(c.id);
                return (
                  <Link
                    key={c.id}
                    href={`/courses/${c.id}`}
                    className="focus-ring group rounded-[14px]"
                  >
                    <Card className="flex h-full flex-col gap-2 px-6 py-5 transition-[box-shadow,border-color,transform] group-hover:-translate-y-px group-hover:border-primary/30 group-hover:shadow-pop">
                      <div className="flex items-start justify-between gap-3">
                        <p className="eyebrow pt-1 !text-muted-foreground">
                          {c.cohorts?.name ?? "Seminary course"}
                        </p>
                        {staff ? (
                          <Badge variant={badge.variant} dot>
                            {badge.label}
                          </Badge>
                        ) : enrolled ? (
                          <Badge variant="success">Enrolled</Badge>
                        ) : (
                          <Badge variant="neutral" dot>
                            Not enrolled
                          </Badge>
                        )}
                      </div>
                      <h3 className="font-display text-[19px] font-black leading-tight tracking-[-0.01em] group-hover:text-primary-ink">
                        {c.title}
                      </h3>
                      <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        {c.description ? (
                          plainExcerpt(c.description)
                        ) : (
                          <em>No description yet.</em>
                        )}
                      </p>
                      <div className="mt-auto flex items-center gap-2 pt-3 text-xs text-muted-foreground">
                        <Avatar name={c.profiles?.full_name ?? "?"} size="sm" solid />
                        <span className="min-w-0 flex-1 truncate font-medium text-foreground-soft">
                          {teacherLine(c.lecturer_name, c.profiles?.full_name) ??
                            "Unassigned"}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-primary-ink opacity-0 transition-opacity group-hover:opacity-100">
                          Open <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    );

  return (
    <ManagedContent
      slug="courses"
      path="/courses"
      edit={mc === "edit"}
      subtree={coursesIndexCopy({
        showStaffBlurb: staff,
        showStudentBlurb: !staff,
        showNewCourse: staff,
        showEmpty: (courses ?? []).length === 0,
        showStaffEmptyHint: staff,
        showStudentEmptyHint: !staff,
        listSlot,
      })}
    />
  );
}

/** "Sep 14 – Nov 2, 2026" from a cohort's date columns (either may be null). */
function termRange(start: string | null, end: string | null): string {
  const fmt = (d: string, year: boolean): string =>
    new Date(`${d}T12:00:00`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(year ? { year: "numeric" } : {}),
    });
  if (start && end) return `${fmt(start, false)} – ${fmt(end, true)}`;
  if (start) return `Begins ${fmt(start, true)}`;
  if (end) return `Ends ${fmt(end, true)}`;
  return "";
}
