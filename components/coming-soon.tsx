// Component: coming soon.
import { Construction } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";

/**
 * Placeholder for phase-2 seminary features (certificates, cohorts, payments,
 * transcripts, analytics). Schema headroom exists; no logic yet by design.
 */
export function ComingSoon({
  feature,
  description,
}: {
  feature: string;
  description: string;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={feature} />
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
          <Construction className="h-10 w-10 text-primary" />
          <p className="font-semibold">Coming soon</p>
          <p className="max-w-md text-sm text-muted-foreground">
            {description}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
