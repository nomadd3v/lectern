// Page for `/admin/pages`.
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth";
import { getManagedVersions } from "@/lib/managed-content/data";
import { listManagedPages } from "@/lib/managed-content/registry";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Managed pages" };

export default async function AdminPagesPage(): Promise<React.ReactElement> {
  await requireAdmin();

  const pages = listManagedPages();
  const rows = await Promise.all(
    pages.map(async (p) => {
      const versions = await getManagedVersions(p.slug);
      return { ...p, lastUpdated: versions[0]?.created_at ?? null };
    })
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Admin"
        title="Pages"
        lede="Edit the fixed copy on these pages in place — click any highlighted text, tweak it, and save. Every save keeps a version you can restore."
      />
      <Card>
        <CardHeader>
          <CardTitle>Managed pages</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No managed pages are registered yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Page</TableHead>
                  <TableHead>Route</TableHead>
                  <TableHead>Last edited</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.slug}>
                    <TableCell className="font-medium">{r.label}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {r.path}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {r.lastUpdated ? formatDate(r.lastUpdated) : "Never edited"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`${r.path}?mc=edit&mcs=${r.slug}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        Edit page
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
