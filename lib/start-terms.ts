/**
 * "When would you like to start?" choices for the quick apply form
 * (components/quick-apply.tsx). Rolling starts (ADR-021): there are no fixed
 * terms any more, so the choice is a rough intent, not a date.
 */

/** Values must match START_TERMS in lib/actions/applications.ts. */
export const START_TERM_OPTIONS = [
  { value: "asap", label: "As soon as I'm approved" },
  { value: "next-month", label: "In the next month" },
  { value: "unsure", label: "Not sure yet" },
] as const;

export const START_TERM_VALUES = START_TERM_OPTIONS.map((o) => o.value);

/** Fixed-term values stored by the old form; still shown in admin and email. */
const LEGACY_LABELS: Record<string, string> = {
  "2026-11-16": "Nov 16 (old term: Old Testament Survey)",
  "2027-02-15": "Feb 15 (old term: Homiletics)",
};

/** Human label for any stored startTerm value, or null if unrecognised. */
export function startTermLabel(value: string): string | null {
  return START_TERM_OPTIONS.find((o) => o.value === value)?.label ?? LEGACY_LABELS[value] ?? null;
}
