// Default editable copy for the transcripts page (overridable by staff via managed content).
import { FileText } from "lucide-react";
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
import { EmptyState, EmptyStateTitle } from "@/components/empty-state";

/**
 * Static, managed copy for /transcripts (the viewer's own transcript).
 *
 * The completed-course count rides inside its <Slot> already parenthesised, so
 * the literal "Completed courses " stays one clean editable phrase instead of
 * splitting into "Completed courses (" + ")".
 */
export function transcriptsCopy(opts?: {
  nameSlot?: ReactNode;
  countSlot?: ReactNode;
  showEmpty?: boolean;
  tableSlot?: ReactNode;
}): ReactNode {
  const { nameSlot, countSlot, showEmpty = true, tableSlot } = opts ?? {};

  return (
    <div className="flex flex-col gap-6">
      <PageHeader>
        <PageHeaderKicker>Your record</PageHeaderKicker>
        <PageHeaderTitle>Transcript</PageHeaderTitle>
        <PageHeaderLede>
          Completed coursework and final grades for <Slot node={nameSlot} />.
        </PageHeaderLede>
      </PageHeader>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            Completed courses <Slot node={countSlot} />
          </CardTitle>
          <CardDescription>
            A course appears here once your instructor marks it complete.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {showEmpty && (
            <EmptyState icon={FileText} className="py-6">
              <EmptyStateTitle>Nothing completed yet — keep going!</EmptyStateTitle>
            </EmptyState>
          )}
          <Slot node={tableSlot} />
        </CardContent>
      </Card>
    </div>
  );
}
