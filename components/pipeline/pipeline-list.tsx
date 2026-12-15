// Component: pipeline list.
"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PersonRow } from "@/components/pipeline/person-row";
import { inSegment, matchesQuery, sortForView, type PipelineRow, type Stage, type View } from "@/lib/pipeline";

/**
 * Search box + the list card. With text in the box the search spans everyone visible (not just the current
 * view) so a person is never "missing"; otherwise the list is the chosen segment, or one exact stage.
 */
export function PipelineList({
  rows, view, stage, eventsReady, today, now, empty,
}: {
  rows: PipelineRow[]; view: View; stage: Stage | null; eventsReady: boolean; today: string; now: number; empty: React.ReactNode;
}): React.ReactElement {
  const [q, setQ] = useState("");
  const searching = q.trim().length > 0;
  const shown = useMemo(() => {
    if (searching) return sortForView(rows.filter((r) => matchesQuery(r, q)), "all");
    const base = stage ? rows.filter((r) => r.stage === stage) : rows.filter((r) => inSegment(r, view));
    return sortForView(base, stage ? "all" : view);
  }, [rows, q, searching, stage, view]);
  const showStage = searching || (!stage && (view === "needs" || view === "all"));

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, email or phone"
          aria-label="Search the pipeline"
          autoComplete="off"
          className="h-11 pl-10"
        />
      </div>
      {shown.length === 0 ? (
        searching ? <p role="status" className="px-1 text-sm text-muted-foreground">No one matches that.</p> : empty
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-[14px] border border-border bg-card shadow-sm">
          {shown.map((r) => (
            <PersonRow key={r.email} r={r} eventsReady={eventsReady} today={today} now={now} showStage={showStage} />
          ))}
        </ul>
      )}
    </div>
  );
}
