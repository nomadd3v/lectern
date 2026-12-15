// Default editable copy for the dashboard page (overridable by staff via managed content).
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PageHeader,
  PageHeaderKicker,
  PageHeaderLede,
  PageHeaderTitle,
} from "@/components/page-header";

/**
 * Static, managed copy for /dashboard. The page renders two entirely different
 * trees depending on the viewer, so this is two slugs — `dashboard-staff` and
 * `dashboard-student` — exactly as /apply splits its customer states.
 *
 * Every literal string here becomes an editable slot. Dynamic regions (the
 * viewer's first name, the announcements feed, course cards, the due list, the
 * interpolated "N enrolment requests" line) ride in <Slot node={…}> so the
 * walker leaves them alone. Interpolated sentences stay dynamic on purpose:
 * managed slots are plain text and cannot carry a placeholder.
 *
 * Both factories must survive being called with NO arguments — the registry
 * derives the manifest that way. Hence every flag defaults to true, so the
 * conditional empty-state sentences always register as slots.
 */

export function dashboardStaffCopy(opts?: {
  nameSlot?: ReactNode;
  dateSlot?: ReactNode;
  roleSlot?: ReactNode;
  actionsSlot?: ReactNode;
  statsSlot?: ReactNode;
  announcementsSlot?: ReactNode;
  pendingSlot?: ReactNode;
  coursesListSlot?: ReactNode;
  showCoursesEmpty?: boolean;
}): ReactNode {
  const {
    nameSlot,
    dateSlot,
    roleSlot,
    actionsSlot,
    statsSlot,
    announcementsSlot,
    pendingSlot,
    coursesListSlot,
    showCoursesEmpty = true,
  } = opts ?? {};

  return (
    <div className="flex flex-col gap-6">
      {/* data-tour target — the guided tour's second step points here. */}
      <PageHeader data-tour="dashboard" actions={<Slot node={actionsSlot} />}>
        <PageHeaderKicker>
          <Slot node={dateSlot} />
        </PageHeaderKicker>
        <PageHeaderTitle>
          Welcome back, <Slot node={nameSlot} />
        </PageHeaderTitle>
        <PageHeaderLede>
          <Slot node={roleSlot} />
        </PageHeaderLede>
      </PageHeader>

      <Slot node={statsSlot} />
      <Slot node={pendingSlot} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <Card className="self-start">
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <CardTitle>Courses</CardTitle>
              <CardDescription>Ordered by term, then sort order</CardDescription>
            </div>
            <Link
              href="/courses"
              className="focus-ring shrink-0 rounded-sm text-[13px] font-semibold text-primary-ink underline decoration-primary-ink/30 underline-offset-4 hover:decoration-primary-ink"
            >
              All courses →
            </Link>
          </CardHeader>
          <CardContent className="px-0 pb-0 pt-3">
            {showCoursesEmpty && (
              <p className="px-6 pb-6 text-sm text-muted-foreground">
                No courses yet — create your first one from the Courses page.
              </p>
            )}
            <Slot node={coursesListSlot} />
          </CardContent>
        </Card>
        <Slot node={announcementsSlot} />
      </div>
    </div>
  );
}

export function dashboardStudentCopy(opts?: {
  nameSlot?: ReactNode;
  dateSlot?: ReactNode;
  statsSlot?: ReactNode;
  announcementsSlot?: ReactNode;
  coursesListSlot?: ReactNode;
  showCoursesEmpty?: boolean;
  dueListSlot?: ReactNode;
  showDueEmpty?: boolean;
}): ReactNode {
  const {
    nameSlot,
    dateSlot,
    statsSlot,
    announcementsSlot,
    coursesListSlot,
    showCoursesEmpty = true,
    dueListSlot,
    showDueEmpty = true,
  } = opts ?? {};

  return (
    <div className="flex flex-col gap-6">
      <PageHeader>
        <PageHeaderKicker>
          <Slot node={dateSlot} />
        </PageHeaderKicker>
        <PageHeaderTitle>
          Welcome back, <Slot node={nameSlot} />
        </PageHeaderTitle>
        <PageHeaderLede>Pick up where you left off in your courses.</PageHeaderLede>
      </PageHeader>

      <Slot node={statsSlot} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <CardTitle>My courses</CardTitle>
                <CardDescription>Lessons you&apos;ve finished, course by course</CardDescription>
              </div>
              <Link
                href="/courses"
                className="focus-ring shrink-0 rounded-sm text-[13px] font-semibold text-primary-ink underline decoration-primary-ink/30 underline-offset-4 hover:decoration-primary-ink"
              >
                Catalog →
              </Link>
            </CardHeader>
            <CardContent className="px-0 pb-0 pt-3">
              {showCoursesEmpty && (
                <p className="px-6 pb-6 text-sm text-muted-foreground">
                  You aren&apos;t enrolled in any courses yet. Your instructor will
                  enroll you once class begins.
                </p>
              )}
              <Slot node={coursesListSlot} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-primary-ink" />
              <CardTitle>Due soon</CardTitle>
            </CardHeader>
            <CardContent className="px-0 pb-0 pt-3">
              {showDueEmpty && (
                <p className="px-6 pb-6 text-sm text-muted-foreground">
                  Nothing due in the near future.
                </p>
              )}
              <Slot node={dueListSlot} />
            </CardContent>
          </Card>
        </div>
        <Slot node={announcementsSlot} />
      </div>
    </div>
  );
}
