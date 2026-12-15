// Default editable copy for the courses page (overridable by staff via managed content).
import Link from "next/link";
import { BookOpen, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  PageHeader,
  PageHeaderKicker,
  PageHeaderLede,
  PageHeaderTitle,
} from "@/components/page-header";
import { EmptyState, EmptyStateBody, EmptyStateTitle } from "@/components/empty-state";

/**
 * Static, managed copy for /courses (the index). One slug: staff and students
 * share the same shell, differing only in two sentences and the "New course"
 * button — so both variants are flag-gated and BOTH default to true, ensuring
 * the manifest registers every slot even though only one renders per viewer.
 */
export function coursesIndexCopy(opts?: {
  showStaffBlurb?: boolean;
  showStudentBlurb?: boolean;
  showNewCourse?: boolean;
  showEmpty?: boolean;
  showStaffEmptyHint?: boolean;
  showStudentEmptyHint?: boolean;
  listSlot?: ReactNode;
}): ReactNode {
  const {
    showStaffBlurb = true,
    showStudentBlurb = true,
    showNewCourse = true,
    showEmpty = true,
    showStaffEmptyHint = true,
    showStudentEmptyHint = true,
    listSlot,
  } = opts ?? {};

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        actions={
          showNewCourse && (
            <Link href="/courses/new" className={buttonVariants()}>
              <Plus className="h-4 w-4" /> New course
            </Link>
          )
        }
      >
        <PageHeaderKicker>Catalog</PageHeaderKicker>
        <PageHeaderTitle>Courses</PageHeaderTitle>
        {showStaffBlurb && <PageHeaderLede>Every seminary course, grouped by term. Hidden courses are visible to staff only.</PageHeaderLede>}
        {showStudentBlurb && (
          <PageHeaderLede>
            Your courses and the rest of the seminary catalog, grouped by term.
          </PageHeaderLede>
        )}
      </PageHeader>

      {showEmpty && (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              icon={BookOpen}
              action={
                showStaffEmptyHint && (
                  <Link href="/courses/new" className={buttonVariants()}>
                    <Plus className="h-4 w-4" /> New course
                  </Link>
                )
              }
            >
              <EmptyStateTitle>No courses yet</EmptyStateTitle>
              {showStaffEmptyHint && (
                <EmptyStateBody>
                  Create your first course to get started.
                </EmptyStateBody>
              )}
              {showStudentEmptyHint && (
                <EmptyStateBody>
                  Your instructor will enroll you once class begins.
                </EmptyStateBody>
              )}
            </EmptyState>
          </CardContent>
        </Card>
      )}

      <Slot node={listSlot} />
    </div>
  );
}
