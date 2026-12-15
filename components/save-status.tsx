// Component: save status.
"use client";

import { createContext, useContext, useEffect, useId, useState } from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A page-level "Saving… / All changes saved" line for surfaces that already
 * save per field (the gradebook's manual-grade cells). It adds NO persistence:
 * each saving control reports its own `pending`/`error` through
 * `useReportSave`, and the line summarises them. Controls rendered outside a
 * provider report into nothing, so they keep working unchanged.
 */
type Entry = { pending: boolean; error: boolean };
type Ctx = {
  report: (id: string, entry: Entry | null) => void;
};

const SaveStatusContext = createContext<Ctx | null>(null);
const SaveStateContext = createContext<{
  pending: number;
  errors: number;
} | null>(null);

export function SaveStatusProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [ctx] = useState<Ctx>(() => ({
    report: (id, entry) =>
      setEntries((prev) => {
        const cur = prev[id];
        if (entry === null) {
          if (!cur) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        }
        if (cur && cur.pending === entry.pending && cur.error === entry.error) {
          return prev;
        }
        return { ...prev, [id]: entry };
      }),
  }));
  const values = Object.values(entries);
  const state = {
    pending: values.filter((e) => e.pending).length,
    errors: values.filter((e) => e.error).length,
  };
  return (
    <SaveStatusContext.Provider value={ctx}>
      <SaveStateContext.Provider value={state}>
        {children}
      </SaveStateContext.Provider>
    </SaveStatusContext.Provider>
  );
}

/** Called by a saving control with its live pending/error state. */
export function useReportSave(pending: boolean, error: boolean): void {
  const ctx = useContext(SaveStatusContext);
  const id = useId();
  useEffect(() => {
    ctx?.report(id, { pending, error });
  }, [ctx, id, pending, error]);
  useEffect(() => () => ctx?.report(id, null), [ctx, id]);
}

export function SaveStatusLine({
  className,
}: {
  className?: string;
}): React.ReactElement | null {
  const state = useContext(SaveStateContext);
  if (!state) return null;
  const { pending, errors } = state;
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-medium",
        errors > 0 && pending === 0
          ? "text-destructive-ink"
          : "text-muted-foreground",
        className
      )}
    >
      {pending > 0 ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          Saving…
        </>
      ) : errors > 0 ? (
        <>
          <AlertCircle className="h-3.5 w-3.5" aria-hidden />
          {errors === 1 ? "A change didn’t save" : `${errors} changes didn’t save`}
          {" — see the highlighted cell"}
        </>
      ) : (
        <>
          <Check className="h-3.5 w-3.5 text-success-ink" aria-hidden />
          All changes saved
        </>
      )}
    </p>
  );
}
