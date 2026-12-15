// Component: quick apply.
"use client";

import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { quickStartApplication } from "@/lib/actions/applications";
import { QUICK_START_CONTACT_NOTICE } from "@/lib/info-request";
import { START_TERM_OPTIONS } from "@/lib/start-terms";

/**
 * Ad landing entry (quickStartApplication): four short fields, no email
 * round-trip. A new visitor is signed in on submit and continues straight
 * into the full questionnaire; the lead is saved either way.
 */
export function QuickApply(): React.ReactElement {
  const options = START_TERM_OPTIONS;
  const preselected = options[0].value;
  return (
    <AuthForm touch action={quickStartApplication} submitLabel="Start my application">
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="firstName" required>
            First name
          </Label>
          <Input id="firstName" name="firstName" autoComplete="given-name" required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="lastName" required>
            Last name
          </Label>
          <Input id="lastName" name="lastName" autoComplete="family-name" required />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email" required>
          Email
        </Label>
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="phone">Mobile phone (optional)</Label>
        <Input id="phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="(555) 010-0123" />
      </div>
      {/* Radio chips, not a <select>: Clarity (Nov 10–12) showed the dropdown
          was the single most-tapped thing on this page and most of those
          sessions ended seconds later — a native picker opening inside the
          Facebook in-app browser reads as leaving the page. Chips show every
          option at once with nothing to open. */}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold">When would you like to start?</legend>
        <div className="flex flex-col gap-2">
          {options.map((o) => (
            <label
              key={o.value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] border border-input bg-card px-3.5 text-[15px] has-[:checked]:border-primary has-[:checked]:ring-2 has-[:checked]:ring-primary/25"
            >
              <input
                type="radio"
                name="startTerm"
                value={o.value}
                defaultChecked={o.value === preselected}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>
                <span className="font-semibold">{o.label}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {/* Submitting this form is the agreement to be contacted (product decision, 2026-12-05: "Everyone
          who filled out the quick form agreed to be contacted. That's the point of the form").
          A notice, not a checkbox. */}
      <p className="text-sm leading-snug text-foreground-soft">
        {QUICK_START_CONTACT_NOTICE}{" "}
        <Link href="/privacy" className="font-semibold text-primary-ink underline underline-offset-4">
          Privacy
        </Link>
      </p>
      {/* Honeypot: hidden from people and screen readers; bots fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
    </AuthForm>
  );
}
