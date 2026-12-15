// Component: due date picker.
"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toDatetimeLocalValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function daysFromNowAt2359(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(23, 59, 0, 0);
  return toDatetimeLocalValue(d);
}

/** cohorts.ends_on is a date-only string ("2026-12-12"); parse it in local time at 11:59 PM. */
function endOfTermValue(endsOn: string): string {
  const [y, m, d] = endsOn.split("-").map(Number);
  const end = new Date(y, (m || 1) - 1, d || 1, 23, 59, 0, 0);
  return toDatetimeLocalValue(end);
}

/**
 * Due-date input with quick-pick chips, still a plain `name=` field so it
 * composes with AuthForm/server-action forms exactly like a bare
 * `<Input type="datetime-local">` would. "End of term" only appears when the
 * course has a cohort with an end date.
 */
export function DueDatePicker({
  id,
  name = "dueAt",
  defaultValue = "",
  termEndsOn,
}: {
  id?: string;
  name?: string;
  defaultValue?: string;
  termEndsOn?: string | null;
}): React.ReactElement {
  const [value, setValue] = useState(defaultValue);

  const chips: { label: string; apply: () => void }[] = [
    { label: "1 week", apply: () => setValue(daysFromNowAt2359(7)) },
    { label: "2 weeks", apply: () => setValue(daysFromNowAt2359(14)) },
    ...(termEndsOn
      ? [{ label: "End of term", apply: () => setValue(endOfTermValue(termEndsOn)) }]
      : []),
    { label: "No due date", apply: () => setValue("") },
  ];

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id ?? name}
        name={name}
        type="datetime-local"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <div className="flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            onClick={chip.apply}
            className="rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}
