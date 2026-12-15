// Component: request info.
"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestInfo } from "@/lib/actions/info-requests";
import { trackContact } from "@/lib/analytics";
import { INFO_REQUEST_CONSENT, type InfoRequestState } from "@/lib/info-request";

/**
 * "Request info": the low-commitment first step before the full application.
 * Name + email (+ optional phone) + a consent tick. On success it fires the Meta
 * Pixel `Contact` event (server sends the matching CAPI event with the same id),
 * shows a confirmation and points onward to /apply.
 */
export function RequestInfo({ id = "request-info" }: { id?: string }): React.ReactElement {
  const [state, formAction, pending] = useActionState<InfoRequestState, FormData>(
    requestInfo,
    null
  );
  const done = state && "done" in state ? state : null;

  useEffect(() => {
    if (done) trackContact(done.eventId);
  }, [done]);

  if (done) {
    return (
      <div id={id} role="status" className="glass-card scroll-mt-24 p-6 text-center sm:p-8">
        <CheckCircle2 aria-hidden className="mx-auto h-10 w-10 text-success" />
        <h2 className="mt-4 font-display text-2xl font-black tracking-[-0.02em]">
          Thanks, we&apos;ll be in touch
        </h2>
        <p className="mx-auto mt-2 max-w-md text-muted-foreground">
          Someone from Example Seminary will reach out soon. If you&apos;d like to get
          ahead, you can start your application any time. It takes about a minute to begin.
        </p>
        <div className="mt-6">
          <Link href="/apply">
            <Button size="lg" className="glass-accent rounded-full px-7 font-bold hover:bg-[#6d2ff7]">
              Continue to the application
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const error = state && "error" in state ? state.error : null;

  return (
    <form
      id={id}
      action={formAction}
      className="glass-card relative flex scroll-mt-24 flex-col gap-4 p-6 sm:p-8"
    >
      <div>
        <h2 className="font-display text-2xl font-black tracking-[-0.02em]">
          Not ready to apply? Request info
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Tell us how to reach you and we&apos;ll answer your questions. No application needed.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-name`} required>
          Name
        </Label>
        <Input id={`${id}-name`} name="fullName" autoComplete="name" required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-email`} required>
          Email
        </Label>
        <Input
          id={`${id}-email`}
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          required
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-phone`}>Phone (optional)</Label>
        <Input
          id={`${id}-phone`}
          name="phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="(555) 010-0123"
        />
      </div>
      <label className="flex cursor-pointer items-start gap-3 text-sm leading-snug text-foreground-soft">
        <input
          type="checkbox"
          name="consent"
          required
          className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
        />
        <span>
          {INFO_REQUEST_CONSENT}{" "}
          <Link href="/privacy" className="font-semibold text-primary-ink underline underline-offset-4">
            Privacy
          </Link>
        </span>
      </label>
      {/* Honeypot: hidden from people and screen readers; bots fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {error && <FormError id={`${id}-error`} message={error} />}
      <Button type="submit" size="lg" className="w-full" disabled={pending} aria-busy={pending || undefined}>
        {pending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
        {pending ? "Please wait…" : "Request info"}
      </Button>
    </form>
  );
}
