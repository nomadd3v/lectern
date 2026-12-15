// Default editable copy for the certificates page (overridable by staff via managed content).
import { Award } from "lucide-react";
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

/** Static, managed copy for /certificates (the list of earned certificates). */
export function certificatesCopy(opts?: {
  showEmpty?: boolean;
  listSlot?: ReactNode;
}): ReactNode {
  const { showEmpty = true, listSlot } = opts ?? {};

  return (
    <div className="flex flex-col gap-6">
      <PageHeader>
        <PageHeaderKicker>Your record</PageHeaderKicker>
        <PageHeaderTitle>Certificates</PageHeaderTitle>
        <PageHeaderLede>
          One certificate per completed course — open it and print (or save as
          PDF).
        </PageHeaderLede>
      </PageHeader>
      {showEmpty && (
        <Card>
          <CardContent className="p-0">
            <EmptyState icon={Award}>
              <EmptyStateTitle>No certificates yet</EmptyStateTitle>
              <EmptyStateBody>
                Certificates are issued when your instructor marks a course
                complete.
              </EmptyStateBody>
            </EmptyState>
          </CardContent>
        </Card>
      )}
      <Slot node={listSlot} />
    </div>
  );
}
