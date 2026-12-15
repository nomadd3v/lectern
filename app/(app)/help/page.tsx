// Page for `/help`.
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireStaff } from "@/lib/auth";
import { listGuidePages } from "@/lib/staff-guide";

export const metadata = { title: "Staff Guide" };

export default async function StaffGuidePage(): Promise<React.ReactElement> {
  await requireStaff();
  const pages = await listGuidePages();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Staff"
        title="Staff Guide"
        lede="Short, step-by-step answers for the things staff do most. Pick a topic."
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {pages.map((p) => (
          <Link key={p.slug} href={`/help/${p.slug}`} className="focus-ring rounded-xl">
            <Card className="h-full transition-colors hover:bg-muted/50">
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2 text-base">
                  {p.title}
                  <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                </CardTitle>
                <CardDescription>{p.summary}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
