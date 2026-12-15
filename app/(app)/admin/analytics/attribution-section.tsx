// Attribution section (route-level helper).
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { HEARD_ABOUT_LABELS } from "@/lib/applications-fields";
import { TRACKED_LINKS } from "@/lib/tracked-links";
import { createClient } from "@/lib/supabase/server";

export const ATTRIBUTION_WINDOWS = {
  "30": { label: "Last 30 days", days: 30 },
  "90": { label: "Last 90 days", days: 90 },
  all: { label: "All time", days: null },
} as const;
export type AttributionWindow = keyof typeof ATTRIBUTION_WINDOWS;

export function parseWindow(raw: string | undefined): AttributionWindow {
  return raw === "30" || raw === "90" || raw === "all" ? raw : "30";
}

function sinceIso(days: number | null): string | undefined {
  return days == null ? undefined : new Date(Date.now() - days * 86_400_000).toISOString();
}

type Row = {
  key: string; // "fb-local" | "fb-local:carousel-2" | "" (unattributed)
  label: string;
  hits: number;
  applications: number;
  accepted: number;
  paidRegistration: number;
  paidCourse: number;
};

const empty = (key: string, label: string): Row => ({
  key,
  label,
  hits: 0,
  applications: 0,
  accepted: 0,
  paidRegistration: 0,
  paidCourse: 0,
});

function add(into: Row, r: Row): void {
  into.hits += r.hits;
  into.applications += r.applications;
  into.accepted += r.accepted;
  into.paidRegistration += r.paidRegistration;
  into.paidCourse += r.paidCourse;
}

function SourceRow({ r, child }: { r: Row; child?: boolean }): React.ReactElement {
  return (
    <TableRow>
      <TableCell className={child ? "pl-8 text-muted-foreground" : "font-medium"}>
        {r.label}
      </TableCell>
      <TableCell>{r.hits}</TableCell>
      <TableCell>{r.applications}</TableCell>
      <TableCell>{r.accepted}</TableCell>
      <TableCell>{r.paidRegistration}</TableCell>
      <TableCell>{r.paidCourse}</TableCell>
    </TableRow>
  );
}

/**
 * "Where students come from" (ADR-018 addendum). The aggregation happens in two
 * SECURITY INVOKER SQL functions (migration 040) rather than in JS: a successful
 * ad push puts far more than PostgREST's 1000-row cap into link_hits. RLS (admin
 * + tenant) applies to every row they read.
 *
 * Counting rules: hits by visit date; applications by submit date (drafts are not
 * applications); paid columns count APPLICANTS from that cohort who have paid.
 */
export async function AttributionSection({
  window,
}: {
  window: AttributionWindow;
}): Promise<React.ReactElement> {
  const supabase = await createClient();
  const days = ATTRIBUTION_WINDOWS[window].days;
  const since = sinceIso(days);

  const [bySource, heard] = await Promise.all([
    supabase.rpc("attribution_by_source", { p_since: since }),
    supabase.rpc("attribution_heard_about", { p_since: since }),
  ]);

  const failed = bySource.error ?? heard.error;

  // Group "<slug>:<variant>" under its slug; keep variant rows as children.
  const groups = new Map<string, { total: Row; variants: Row[] }>();
  const direct = empty("", "Direct / unknown");
  for (const s of (bySource.data ?? []) as {
    source: string | null;
    hits: number;
    applications: number;
    accepted: number;
    paid_registration: number;
    paid_course: number;
  }[]) {
    const row: Row = {
      key: s.source ?? "",
      label: s.source ?? "Direct / unknown",
      hits: Number(s.hits),
      applications: Number(s.applications),
      accepted: Number(s.accepted),
      paidRegistration: Number(s.paid_registration),
      paidCourse: Number(s.paid_course),
    };
    if (s.source == null) {
      add(direct, row);
      continue;
    }
    const [slug, variant] = s.source.split(":");
    const g = groups.get(slug) ?? {
      total: empty(slug, TRACKED_LINKS[slug]?.label ?? slug),
      variants: [],
    };
    add(g.total, row);
    if (variant) g.variants.push({ ...row, label: `${slug}:${variant}` });
    groups.set(slug, g);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => b.total.applications - a.total.applications || b.total.hits - a.total.hits
  );

  const heardRows = ((heard.data ?? []) as { heard_about: string | null; applications: number }[])
    .map((h) => ({
      label:
        h.heard_about == null
          ? "Not answered"
          : (HEARD_ABOUT_LABELS[h.heard_about as keyof typeof HEARD_ABOUT_LABELS] ?? h.heard_about),
      n: Number(h.applications),
    }))
    .sort((a, b) => b.n - a.n);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Where students come from</CardTitle>
        <CardDescription>
          Tracked links (<code>/go/&lt;slug&gt;?v=&lt;variant&gt;</code>) followed through to
          applications. Applications are counted by submit date; paid columns are the number
          of those applicants who have paid a course fee. A person is
          credited to the first link they used (60-day cookie). Applicants with no tracked
          link are &ldquo;Direct / unknown&rdquo;.
        </CardDescription>
        <div className="flex gap-3 pt-2 text-sm">
          {(Object.keys(ATTRIBUTION_WINDOWS) as AttributionWindow[]).map((w) => (
            <Link
              key={w}
              href={`/admin/analytics?window=${w}`}
              className={
                w === window ? "font-semibold underline" : "text-muted-foreground hover:underline"
              }
            >
              {ATTRIBUTION_WINDOWS[w].label}
            </Link>
          ))}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {failed ? (
          <p className="text-sm text-destructive">
            Couldn&apos;t load attribution ({failed.message}). Has migration 040 been applied?
          </p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead>
                  <TableHead>Link hits</TableHead>
                  <TableHead>Applications</TableHead>
                  <TableHead>Accepted</TableHead>
                  <TableHead>Paid registration</TableHead>
                  <TableHead>Paid course fee</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ordered.flatMap((g) => [
                  <SourceRow key={g.total.key} r={g.total} />,
                  ...g.variants
                    .sort((a, b) => b.applications - a.applications || b.hits - a.hits)
                    .map((v) => <SourceRow key={v.key} r={v} child />),
                ])}
                <SourceRow r={direct} />
              </TableBody>
            </Table>

            <div>
              <h3 className="mb-2 text-sm font-semibold">How applicants say they heard about us</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Answer</TableHead>
                    <TableHead>Applications</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {heardRows.map((h) => (
                    <TableRow key={h.label}>
                      <TableCell>{h.label}</TableCell>
                      <TableCell>{h.n}</TableCell>
                    </TableRow>
                  ))}
                  {heardRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={2} className="text-muted-foreground">
                        No applications in this window.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
