// Page for `/admin/applications`.
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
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
import { deleteApplication } from "@/lib/actions/applications";
import { ConfirmButton } from "@/components/confirm-button";
import { EDUCATION_LEVEL_LABELS } from "@/lib/applications-fields";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/types";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { ClipboardList, Eye } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { Stat, StatRow } from "@/components/ui/stat";
import { startTermLabel } from "@/lib/start-terms";

export const metadata = { title: "Applications" };

type Application = Database["lectern"]["Tables"]["applications"]["Row"];

function statusBadge(status: Application["status"]): React.ReactElement {
  if (status === "submitted") return <Badge variant="warning">Needs review</Badge>;
  if (status === "accepted") return <Badge variant="success">Accepted</Badge>;
  if (status === "rejected")
    return <Badge variant="destructive">Declined</Badge>;
  return <Badge variant="outline">{status}</Badge>;
}

/** Soft delete (ADR-002 soft_delete RPC): hides the application from every staff list. */
function ArchiveApplicationForm({ a }: { a: Application }): React.ReactElement {
  return (
    <form action={deleteApplication}>
      <input type="hidden" name="applicationId" value={a.id} />
      <ConfirmButton
        size="sm"
        variant="ghost"
        message={`Archive ${a.full_name ?? a.email ?? "this"}'s application? It will be hidden from the applications list. This can only be undone from the console.`}
        confirmLabel="Archive"
      >
        Archive
        <span className="sr-only"> {a.full_name}&rsquo;s application</span>
      </ConfirmButton>
    </form>
  );
}

function ApplicationsTable({
  rows,
  caption,
}: {
  rows: Application[];
  caption: string;
}): React.ReactElement {
  return (
    <Table caption={caption} stackOnMobile>
      <TableHeader>
        <TableRow>
          <TableHead>Applicant</TableHead>
          <TableHead>Education</TableHead>
          <TableHead>Submitted</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>
            <span className="sr-only">Open</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((a) => (
          <TableRow key={a.id}>
            <TableCell>
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={a.full_name} className="max-sm:hidden" />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{a.full_name ?? "—"}</div>
                  <div className="truncate text-xs font-normal text-muted-foreground">
                    {a.email}
                  </div>
                </div>
              </div>
            </TableCell>
            <TableCell label="Education">
              {(a.education_level &&
                EDUCATION_LEVEL_LABELS[a.education_level]) ??
                "—"}
            </TableCell>
            <TableCell label="Submitted" className="whitespace-nowrap">
              {formatDate(a.submitted_at)}
            </TableCell>
            <TableCell label="Status">{statusBadge(a.status)}</TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-2 max-sm:justify-start max-sm:pt-1">
                <Link
                  href={`/admin/applications/${a.id}`}
                  className={buttonVariants({
                    size: "sm",
                    variant: a.status === "submitted" ? "default" : "outline",
                  })}
                >
                  {a.status === "submitted" ? "Review" : "Open"}
                  <span className="sr-only"> {a.full_name}&rsquo;s application</span>
                </Link>
                <ArchiveApplicationForm a={a} />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function StartedTable({ rows }: { rows: Application[] }): React.ReactElement {
  return (
    <Table caption="Quick-form leads" stackOnMobile>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Phone</TableHead>
          <TableHead>Start</TableHead>
          <TableHead>Came from</TableHead>
          <TableHead>Started</TableHead>
          <TableHead>
            <span className="sr-only">Archive</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((a) => {
          const ans = (a.answers ?? {}) as Record<string, unknown>;
          const phone = typeof ans.phone === "string" ? ans.phone : "";
          const term = typeof ans.startTerm === "string" ? ans.startTerm : "";
          return (
            <TableRow key={a.id}>
              <TableCell>
                <div className="min-w-0">
                  <div className="truncate font-semibold">{a.full_name ?? "—"}</div>
                  <a href={`mailto:${a.email}`} className="truncate text-xs text-muted-foreground underline-offset-4 hover:underline">
                    {a.email}
                  </a>
                </div>
              </TableCell>
              <TableCell label="Phone">
                {phone ? (
                  <a href={`tel:${phone}`} className="underline underline-offset-4">
                    {phone}
                  </a>
                ) : (
                  "—"
                )}
              </TableCell>
              <TableCell label="Start">{startTermLabel(term) ?? "—"}</TableCell>
              <TableCell label="Came from">{a.source ?? "—"}</TableCell>
              <TableCell label="Started" className="whitespace-nowrap">
                {formatDate(typeof ans.quickStartAt === "string" ? ans.quickStartAt : a.created_at)}
              </TableCell>
              <TableCell className="text-right">
                <ArchiveApplicationForm a={a} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export default async function AdminApplicationsPage(): Promise<React.ReactElement> {
  await requireStaff();
  const supabase = await createClient();
  const { data: applications } = await supabase
    .from("applications")
    .select("*")
    .is("deleted_at", null)
    .order("submitted_at", { ascending: false, nullsFirst: false });

  const needsReview = (applications ?? []).filter(
    (a) => a.status === "submitted"
  );
  const decided = (applications ?? []).filter(
    (a) => a.status === "accepted" || a.status === "rejected"
  );

  // Quick-start leads (the ad landing form): drafts that left contact details.
  const started = (applications ?? []).filter(
    (a) =>
      a.status === "draft" &&
      typeof (a.answers as Record<string, unknown> | null)?.quickStartAt === "string"
  );

  const declined = decided.filter((a) => a.status === "rejected").length;
  const oldest = needsReview.reduce<string | null>(
    (min, a) => (a.submitted_at && (!min || a.submitted_at < min) ? a.submitted_at : min),
    null
  );
  const oldestDays = oldest
    ? Math.max(0, Math.floor((new Date().getTime() - new Date(oldest).getTime()) / 86_400_000))
    : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Staff · Admissions"
        title="Applications"
        lede="Review seminary applications and decide on admission."
        actions={
          <Link
            href="/apply?preview=entry"
            className={buttonVariants({ variant: "outline" })}
          >
            <Eye className="h-4 w-4" />
            Preview applicant view
          </Link>
        }
      />

      <StatRow>
        <Stat
          label="Needs review"
          value={needsReview.length}
          tone={needsReview.length > 0 ? "warning" : "default"}
          sub={
            oldestDays !== null
              ? `oldest ${oldestDays} day${oldestDays === 1 ? "" : "s"}`
              : "all caught up"
          }
        />
        <Stat label="Accepted" value={decided.length - declined} />
        <Stat label="Declined" value={declined} />
        <Stat label="All applications" value={(applications ?? []).length} />
      </StatRow>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Needs review
            <Badge variant={needsReview.length > 0 ? "warning" : "neutral"} dot={false}>
              {needsReview.length}
            </Badge>
          </CardTitle>
          <CardDescription>
            Submitted applications awaiting an admissions decision.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {needsReview.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="Nothing waiting on a decision"
              body="Submitted applications will appear here for review."
              className="py-6"
            />
          ) : (
            <ApplicationsTable
              rows={needsReview}
              caption="Applications awaiting a decision"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Started, not finished
            <Badge variant={started.length > 0 ? "warning" : "neutral"} dot={false}>
              {started.length}
            </Badge>
          </CardTitle>
          <CardDescription>
            People who left their details on the quick form but haven&apos;t
            submitted the full application yet. A call or text helps.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {started.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No new leads"
              body="Quick-form sign-ups from the ads will appear here."
              className="py-6"
            />
          ) : (
            <StartedTable rows={started} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            Decided{" "}
            <span className="font-sans text-sm font-normal text-muted-foreground">
              · {decided.length}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {decided.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No decisions yet"
              body="Accepted and declined applications will be listed here."
              className="py-6"
            />
          ) : (
            <ApplicationsTable rows={decided} caption="Decided applications" />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
