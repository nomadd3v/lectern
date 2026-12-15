// Component: grade scale grid.
"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deleteGradeBand, saveGradeScale } from "@/lib/actions/grade-scale";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ui/confirm-dialog";

type Row = {
  key: string; // stable client key (id for saved rows, draft-N for new ones)
  id?: string;
  letter: string;
  minPct: string; // kept as text while editing; validated on save
};

/**
 * Spreadsheet-style editor for the grading scale: click a cell and type, Tab
 * between cells, add a band by typing into the blank bottom row. Nothing hits
 * the server until Save, except row removal (immediate, confirmed) — the
 * soft_delete RPC still refuses to shrink the scale below two bands.
 */
export function GradeScaleGrid({
  bands,
}: {
  bands: { id: string; letter: string; min_pct: number }[];
}): React.ReactElement {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() =>
    bands.map((b) => ({ key: b.id, id: b.id, letter: b.letter, minPct: String(b.min_pct) }))
  );
  const [draftSeq, setDraftSeq] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const { confirm, dialog } = useConfirm();

  const saved = useMemo(
    () =>
      new Map(
        bands.map((b) => [b.id, { letter: b.letter, minPct: String(b.min_pct) }])
      ),
    [bands]
  );
  const dirty = rows.some((r) => {
    if (!r.id) return r.letter.trim() !== "" || r.minPct.trim() !== "";
    const s = saved.get(r.id);
    return !s || s.letter !== r.letter || Number(s.minPct) !== Number(r.minPct);
  });

  // Display order: highest cutoff first, blank drafts at the bottom.
  const ordered = useMemo(() => {
    const filled = rows.filter((r) => r.minPct.trim() !== "" && !Number.isNaN(Number(r.minPct)));
    const blank = rows.filter((r) => r.minPct.trim() === "" || Number.isNaN(Number(r.minPct)));
    return [...filled.sort((a, b) => Number(b.minPct) - Number(a.minPct)), ...blank];
  }, [rows]);

  function edit(key: string, patch: Partial<Pick<Row, "letter" | "minPct">>): void {
    setError(null);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function addRow(): void {
    setRows((rs) => [...rs, { key: `draft-${draftSeq}`, letter: "", minPct: "" }]);
    setDraftSeq((n) => n + 1);
  }

  async function removeRow(row: Row): Promise<void> {
    if (!row.id) {
      setRows((rs) => rs.filter((r) => r.key !== row.key));
      return;
    }
    const ok = await confirm({
      title: `Remove the “${row.letter}” band?`,
      description: "Grades in that range fall to the band below it.",
      confirmLabel: "Remove band",
    });
    if (!ok) return;
    const fd = new FormData();
    fd.set("bandId", row.id);
    startSaving(async () => {
      try {
        await deleteGradeBand(fd);
        setRows((rs) => rs.filter((r) => r.key !== row.key));
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't remove that band.");
      }
    });
  }

  function save(): void {
    const payload = rows
      .filter((r) => !(r.letter.trim() === "" && r.minPct.trim() === "")) // ignore untouched blanks
      .map((r) => ({ id: r.id, letter: r.letter.trim(), minPct: r.minPct }));
    startSaving(async () => {
      const result = await saveGradeScale(payload);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setError(null);
      router.refresh();
    });
  }

  // Range preview per row, from the currently-typed cutoffs (like a live
  // formula column): this band's cutoff up to just under the next one.
  function rangeFor(row: Row): string {
    const pct = Number(row.minPct);
    if (row.minPct.trim() === "" || Number.isNaN(pct)) return "";
    const above = ordered
      .map((r) => Number(r.minPct))
      .filter((n) => !Number.isNaN(n) && n > pct)
      .sort((a, b) => a - b)[0];
    return above === undefined ? `${pct}% and up` : `${pct}% – <${above}%`;
  }

  const cell =
    "w-full bg-transparent px-3 py-2 text-sm outline-none focus:bg-primary/5 focus:ring-2 focus:ring-inset focus:ring-primary/40";

  return (
    <div className="flex flex-col gap-3">
      {dialog}
      <div className="overflow-hidden rounded-md border border-border">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="w-28 px-3 py-2 font-medium">Letter</th>
              <th className="w-44 px-3 py-2 font-medium">Earned at or above</th>
              <th className="px-3 py-2 font-medium">Counts as</th>
              <th className="w-10 px-1 py-2" />
            </tr>
          </thead>
          <tbody>
            {ordered.map((r) => (
              <tr key={r.key} className="border-b border-border last:border-0 hover:bg-muted/30">
                <td className="border-r border-border p-0">
                  <input
                    aria-label="Letter"
                    className={cn(cell, "font-semibold")}
                    value={r.letter}
                    maxLength={4}
                    placeholder="B+"
                    onChange={(e) => edit(r.key, { letter: e.target.value })}
                  />
                </td>
                <td className="border-r border-border p-0">
                  <input
                    aria-label="Cutoff percent"
                    className={cn(cell, "tabular-nums")}
                    value={r.minPct}
                    inputMode="decimal"
                    placeholder="e.g. 87"
                    onChange={(e) =>
                      edit(r.key, { minPct: e.target.value.replace(/[^0-9.]/g, "") })
                    }
                  />
                </td>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">
                  {rangeFor(r)}
                </td>
                <td className="px-1 py-1 text-center">
                  <button
                    type="button"
                    aria-label={`Remove ${r.letter || "row"}`}
                    className="focus-ring rounded p-1.5 text-muted-foreground hover:bg-destructive-soft hover:text-destructive-ink"
                    onClick={() => void removeRow(r)}
                    disabled={saving}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={addRow} disabled={saving}>
          + Add band
        </Button>
        {dirty && (
          <Button type="button" size="sm" onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Save changes
          </Button>
        )}
        {dirty && !saving && (
          <span className="text-sm text-muted-foreground">Unsaved changes</span>
        )}
        {error && <span className="text-sm text-destructive">{error}</span>}
      </div>
    </div>
  );
}
