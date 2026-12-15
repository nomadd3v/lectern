// Component: auth form.
"use client";

import { useActionState, useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import type { FormState } from "@/lib/actions/auth";

/**
 * Shared shell for login/signup forms: wires useActionState around a server
 * action and renders the error + pending state. On a failed submit the error
 * summary is announced and the first field is refocused so the user can fix
 * and resubmit without hunting.
 */
export function AuthForm({
  action,
  submitLabel,
  children,
  touch = false,
  successMessage,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  submitLabel: string;
  children: React.ReactNode;
  /** 44px primary action for the front-door forms (login, signup, apply). */
  touch?: boolean;
  /** Shown after an action that returns null (no error). Forms that redirect on success leave this unset. */
  successMessage?: string;
}): React.ReactElement {
  const [state, formAction, pending] = useActionState(
    async (prev: FormState | { ok: true }, formData: FormData): Promise<FormState | { ok: true }> =>
      (await action(prev && "error" in prev ? prev : null, formData)) ?? { ok: true },
    null as FormState | { ok: true }
  );
  const error = state && "error" in state ? state.error : null;
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!error) return;
    const first = formRef.current?.querySelector<HTMLElement>(
      "input:not([type=hidden]), textarea, select"
    );
    first?.focus();
  }, [error, state]);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4">
      {children}
      {error && <FormError id="form-error" message={error} />}
      {successMessage && !pending && state && "ok" in state && (
        <p role="status" className="text-sm font-medium text-emerald-700">
          {successMessage}
        </p>
      )}
      <Button
        type="submit"
        size={touch ? "lg" : "default"}
        className={touch ? "mt-1 w-full" : undefined}
        disabled={pending}
        aria-busy={pending || undefined}
      >
        {pending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
        {pending ? "Please wait…" : submitLabel}
      </Button>
    </form>
  );
}
