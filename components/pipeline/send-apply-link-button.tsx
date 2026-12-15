// Component: send apply link button.
"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { sendApplyLink } from "@/lib/actions/pipeline";

export function SendApplyLinkButton({ email, label }: { email: string; label: string }): React.ReactElement {
  const [state, action, pending] = useActionState(sendApplyLink, null);
  return (
    <form action={action} className="flex flex-col gap-1.5">
      <input type="hidden" name="email" value={email} />
      <Button type="submit" size="touch" disabled={pending}>{pending ? "Sending" : label}</Button>
      {state && "ok" in state && <span role="status" className="text-sm text-success-ink">{state.ok}</span>}
      {state && "error" in state && <span role="alert" className="text-sm text-destructive-ink">{state.error}</span>}
    </form>
  );
}
