// Component: log contact form.
"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/ui/form-error";
import { logContact } from "@/lib/actions/pipeline";

const CHANNELS: { value: string; label: string }[] = [
  { value: "call", label: "Call" },
  { value: "text", label: "Text" },
  { value: "email", label: "Email" },
  { value: "in_person", label: "In person" },
  { value: "other", label: "Other" },
];

/** Inline "log a contact" form: channel pills, note, Save. The date is today unless "Change date" is opened. */
export function LogContactForm({
  email,
  today,
  initialChannel = "call",
}: {
  email: string;
  today: string;
  initialChannel?: string;
}): React.ReactElement {
  const [state, action, pending] = useActionState(logContact, null);
  const [showDate, setShowDate] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="email" value={email} />
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">How did you reach them</legend>
        {CHANNELS.map((c) => (
          <label key={c.value} className="cursor-pointer">
            <input type="radio" name="channel" value={c.value} defaultChecked={c.value === initialChannel} className="peer sr-only" />
            <span className="inline-flex min-h-11 items-center rounded-full border border-border-strong bg-card px-4 text-sm font-semibold peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
              {c.label}
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Note (optional)
        <Input name="note" maxLength={500} placeholder="Left a voicemail" autoComplete="off" />
      </label>
      <input type="date" name="occurredOn" defaultValue={today} max={today} hidden={!showDate} aria-label="Date" className="h-11 rounded-[10px] border border-input bg-card px-3.5 text-[15px]" />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="touch" disabled={pending}>{pending ? "Saving" : "Save"}</Button>
        {!showDate && (
          <button type="button" onClick={() => setShowDate(true)} className="min-h-11 text-sm font-medium text-primary-ink underline-offset-4 hover:underline">
            Change date
          </button>
        )}
        {state && "ok" in state && <span role="status" className="text-sm text-success-ink">{state.ok}</span>}
      </div>
      {state && "error" in state && <FormError message={state.error} />}
    </form>
  );
}
