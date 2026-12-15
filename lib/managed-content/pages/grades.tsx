// Default editable copy for the grades page (overridable by staff via managed content).
import Link from "next/link";
import { GraduationCap } from "lucide-react";
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";
import { Card, CardContent } from "@/components/ui/card";
import {
  PageHeader,
  PageHeaderKicker,
  PageHeaderLede,
  PageHeaderTitle,
} from "@/components/page-header";
import { EmptyState, EmptyStateBody, EmptyStateTitle } from "@/components/empty-state";

/**
 * Static, managed copy for /grades. Staff and students get structurally
 * different pages (different heading, different body), so this is two slugs —
 * `grades-staff` and `grades-student` — the same split /dashboard uses.
 */

export function gradesStaffCopy(): ReactNode {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader>
        <PageHeaderKicker>Staff</PageHeaderKicker>
        <PageHeaderTitle>Grades</PageHeaderTitle>
      </PageHeader>
      <Card>
        <CardContent className="p-5 text-sm text-muted-foreground">
          As staff, use each course&apos;s Manage → Gradebook to see student
          grades. Start from{" "}
          <Link href="/courses" className="text-primary underline">
            your courses →
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}

export function gradesStudentCopy(opts?: {
  showEmpty?: boolean;
  listSlot?: ReactNode;
}): ReactNode {
  const { showEmpty = true, listSlot } = opts ?? {};

  return (
    <div className="flex flex-col gap-6">
      <PageHeader>
        <PageHeaderKicker>Your record</PageHeaderKicker>
        <PageHeaderTitle>My grades</PageHeaderTitle>
        <PageHeaderLede>Across all your enrolled courses.</PageHeaderLede>
      </PageHeader>

      {showEmpty && (
        <Card>
          <CardContent className="p-0">
            <EmptyState icon={GraduationCap}>
              <EmptyStateTitle>No grades yet</EmptyStateTitle>
              <EmptyStateBody>
                You aren&apos;t enrolled in any courses yet.
              </EmptyStateBody>
            </EmptyState>
          </CardContent>
        </Card>
      )}

      <Slot node={listSlot} />
    </div>
  );
}
