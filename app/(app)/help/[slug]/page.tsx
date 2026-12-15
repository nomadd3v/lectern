// Page for `/help/[slug]`.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { getProfile, isStaff, requireStaff } from "@/lib/auth";
import { getGuidePage, listGuidePages } from "@/lib/staff-guide";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<{ title: string }> {
  // Metadata runs before the page's gate: don't leak guide titles to non-staff.
  const profile = await getProfile();
  if (!profile || !isStaff(profile)) return { title: "Staff Guide" };
  const { slug } = await params;
  const found = await getGuidePage(slug);
  return { title: found ? `${found.page.title} · Staff Guide` : "Staff Guide" };
}

export default async function StaffGuideArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<React.ReactElement> {
  await requireStaff();
  const { slug } = await params;
  const found = await getGuidePage(slug);
  if (!found) notFound();
  const all = await listGuidePages();
  const i = all.findIndex((p) => p.slug === slug);
  const next = i >= 0 ? all[i + 1] : undefined;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        breadcrumb={
          <Link
            href="/help"
            className="focus-ring inline-flex items-center gap-1 rounded-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft aria-hidden className="h-3.5 w-3.5" /> Staff Guide
          </Link>
        }
        kicker="Staff Guide"
        title={found.page.title}
        lede={found.page.summary}
      />
      <Card>
        <CardContent className="p-5 sm:p-6">
          <Markdown className="prose-reading">{found.body}</Markdown>
        </CardContent>
      </Card>
      {next && (
        <Link
          href={`/help/${next.slug}`}
          className="focus-ring w-fit text-sm font-semibold text-primary-ink underline underline-offset-4"
        >
          Next: {next.title}
        </Link>
      )}
    </div>
  );
}
