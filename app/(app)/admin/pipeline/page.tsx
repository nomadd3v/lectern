// Page for `/admin/pipeline`.
import Link from "next/link";
import { CheckCircle2, Inbox } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/pipeline/copy-button";
import { PipelineList } from "@/components/pipeline/pipeline-list";
import { requireAdmin } from "@/lib/auth";
import { countByView, parseStageParam, parseViewParam, STAGE_LABELS, VIEW_LABELS, type Stage, type View } from "@/lib/pipeline";
import { loadPipeline } from "@/lib/pipeline-data";
import { cn } from "@/lib/utils";

export const metadata = { title: "Pipeline" };

const EMPTY: Record<Stage, string> = {
  asked: "Nobody is waiting at this step.",
  started: "Nobody has an unfinished application.",
  applied: "No applications are waiting for review.",
  accepted: "Nobody is accepted and waiting.",
  paid: "Nobody has paid without being enrolled.",
  enrolled: "Nobody is enrolled yet.",
  signed_up: "Nobody has only signed up.",
  dropped: "Nobody has dropped or been declined.",
  archived: "Nothing is archived.",
};

const PILLS: readonly View[] = ["needs", "leads", "applicants", "students", "all"];

export default async function AdminPipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string | string[]; view?: string | string[]; internal?: string | string[] }>;
}): Promise<React.ReactElement> {
  await requireAdmin();
  const sp = await searchParams;
  const stage = parseStageParam(sp.stage);
  const view = parseViewParam(sp.view);
  const internal = (Array.isArray(sp.internal) ? sp.internal[0] : sp.internal) === "1";
  const { rows, eventsReady } = await loadPipeline();
  const visible = rows.filter((r) => internal || !r.internal);
  const counts = countByView(rows, internal);
  const at = new Date();
  const today = at.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const now = at.getTime();

  const href = (v: View | null, i = internal) => {
    const q = new URLSearchParams();
    if (v && v !== "needs") q.set("view", v);
    if (i) q.set("internal", "1");
    const qs = q.toString();
    return `/admin/pipeline${qs ? `?${qs}` : ""}`;
  };
  const pill = (active: boolean) =>
    cn(
      "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold whitespace-nowrap",
      active ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card text-foreground hover:bg-muted"
    );

  const empty = stage ? (
    <EmptyState icon={Inbox} title="Nobody here" body={EMPTY[stage]} />
  ) : view === "needs" ? (
    <EmptyState
      icon={CheckCircle2}
      title="All caught up"
      body="Nobody needs you right now."
      action={<Link href={href("all")} className="text-sm font-medium text-primary-ink underline-offset-4 hover:underline">See everyone</Link>}
    />
  ) : (
    <EmptyState icon={Inbox} title="Nobody here" body="No one is in this group." />
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        kicker="Admin"
        title="Pipeline"
        lede={`${counts.all} people · ${counts.needs} need you`}
        actions={<CopyButton value="/apply" isPath label="Copy apply link" variant="outline" size="touch" />}
      />
      <p className="-mt-2 text-xs text-muted-foreground">
        <Link href={href(stage ? null : view, !internal)} className="underline-offset-4 hover:underline">
          {internal ? "Hide test and staff accounts" : "Show test and staff accounts"}
        </Link>
      </p>

      {!eventsReady && (
        <p role="status" className="rounded-[10px] border border-border bg-warning-soft px-3.5 py-2.5 text-sm text-warning-ink">
          The contact log is not set up yet, so logging contacts and emailing apply links are off.
        </p>
      )}

      {stage ? (
        <p className="flex items-center gap-2 text-sm">
          <Badge variant="secondary">{STAGE_LABELS[stage]}</Badge>
          <Link href={href(null)} className="font-medium text-primary-ink underline-offset-4 hover:underline">Back to Needs you</Link>
        </p>
      ) : (
        <nav aria-label="Pipeline views" className="relative -mx-4 sm:mx-0">
          <ul className="flex gap-2 overflow-x-auto px-4 pb-1 pr-10 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pr-0">
            {PILLS.filter((v) => v === "needs" || counts[v] > 0).map((v) => (
              <li key={v}>
                <Link href={href(v)} aria-current={view === v ? "page" : undefined} className={pill(view === v)}>
                  {VIEW_LABELS[v]}
                  <Badge variant={view === v ? "default" : "neutral"} className={view === v ? "bg-primary-foreground/20" : undefined}>{counts[v]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
          <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background to-transparent sm:hidden" />
        </nav>
      )}

      <PipelineList rows={visible} view={view} stage={stage} eventsReady={eventsReady} today={today} now={now} empty={empty} />

      {!stage && counts.closed > 0 && view !== "closed" && (
        <p className="text-sm">
          <Link href={href("closed")} className="inline-flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:underline">
            Closed ({counts.closed})
          </Link>
        </p>
      )}
    </div>
  );
}
