// Default editable copy for the apply page (overridable by staff via managed content).
import { Mail } from "lucide-react";
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";

/**
 * Static, managed copy for the PUBLIC /apply page — the customer-facing
 * surface (ADR-011 dispatcher). The page renders different branches by auth /
 * application state, so each customer-visible branch gets its OWN slug and
 * factory; the page arms one at a time in edit mode (?mc=edit&mcs=<slug>)
 * so the editor's single-slug save path holds.
 *
 * Same single-source rule as about.tsx: these factories feed both the render
 * (via <ManagedContent subtree={…}>) and the manifest (registry, no args).
 * Dynamic nodes (the email-entry form) are injected via <Slot> — never walked.
 */

/** Signed-out first visit: headline + invitation blurb + the email form. */
export function applyEntryCopy(opts?: { entryForm?: ReactNode }): ReactNode {
  return (
    <div className="mx-auto max-w-md">
      <h1 className="font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Apply to Example Seminary</h1>
      <p className="mt-3 text-muted-foreground">
        Equipping men and women called to vocational ministry. Enter your
        email and we&apos;ll send you a secure link to start your
        application.
      </p>
      <div className="mt-8">
        <Slot node={opts?.entryForm} />
      </div>
    </div>
  );
}

/** Signed-out, magic link sent: the "check your email" confirmation panel. */
export function applySentCopy(): ReactNode {
  return (
    <div className="mx-auto max-w-md text-center">
      <Mail className="mx-auto h-10 w-10 text-primary" />
      <h1 className="mt-4 font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Check your email</h1>
      <p className="mt-2 text-muted-foreground">
        We sent you a secure link to continue your application. Click it
        to pick up right where you left off — no password needed.
      </p>
    </div>
  );
}
