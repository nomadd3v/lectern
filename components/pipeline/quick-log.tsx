// Component: quick log.
"use client";

import { useActionState } from "react";
import { X } from "lucide-react";
import { logContact } from "@/lib/actions/pipeline";

const OUTCOMES = ["Reached", "No answer", "Left voicemail"] as const;
const chip =
  "inline-flex min-h-11 items-center rounded-full border border-border-strong bg-card px-4 text-sm font-semibold hover:bg-muted disabled:opacity-50";

/** Shown on a row right after Call / Text / Email is tapped: one tap logs the outcome with today's date. */
export function QuickLog({
  email,
  channel,
  today,
  onDismiss,
  onAddNote,
}: {
  email: string;
  channel: string;
  today: string;
  onDismiss: () => void;
  onAddNote: () => void;
}): React.ReactElement {
  const [state, action, pending] = useActionState(logContact, null);
  if (state && "ok" in state) {
    return (
      <div role="status" className="flex min-h-11 items-center justify-between gap-2 border-t border-border bg-success-soft px-4 text-sm text-success-ink">
        <span>Logged.</span>
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="flex h-11 w-11 items-center justify-center"><X className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 border-t border-border bg-canvas px-4 py-2">
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="channel" value={channel} />
      <input type="hidden" name="occurredOn" value={today} />
      <span className="text-sm font-medium">Log it?</span>
      {OUTCOMES.map((o) => (
        <button key={o} type="submit" name="note" value={o} disabled={pending} className={chip}>{o}</button>
      ))}
      <button type="button" onClick={onAddNote} className={chip}>Add note</button>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="ml-auto flex h-11 w-11 items-center justify-center text-muted-foreground"><X className="h-4 w-4" /></button>
      {state && "error" in state && <span role="alert" className="w-full text-sm text-destructive-ink">{state.error}</span>}
    </form>
  );
}
