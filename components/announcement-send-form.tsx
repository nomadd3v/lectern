// Component: announcement send form.
"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormError } from "@/components/ui/form-error";
import { sendRestructureAnnouncement } from "@/lib/actions/announcement";
import { ANNOUNCEMENT_KEY } from "@/lib/announcement";

const GROUPS = [
  ["student", "Students"],
  ["applicant", "Applicants"],
  ["info_lead", "Info leads"],
] as const;

export function AnnouncementSendForm(): React.ReactElement {
  const [state, formAction, pending] = useActionState(sendRestructureAnnouncement, null);
  const result = state && "result" in state ? state.result : null;

  return (
    <div className="flex flex-col gap-6">
      <form action={formAction} className="flex max-w-xl flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="skip">Leave out these addresses</Label>
          <Textarea id="skip" name="skip" rows={4} placeholder="One per line, or separated by commas" disabled={pending} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="confirm">Type {ANNOUNCEMENT_KEY} to send (leave blank for a dry run)</Label>
          <Input id="confirm" name="confirm" autoComplete="off" disabled={pending} />
        </div>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Working. Do not close this page." : "Run"}
          </Button>
        </div>
      </form>

      {state && "error" in state && <FormError message={state.error} />}

      {result && (
        <section className="flex flex-col gap-4" aria-live="polite">
          <p className="text-sm">
            <strong>{result.mode === "send" ? "Sent" : "Dry run (nothing was sent)"}.</strong>{" "}
            {result.recipients.length} recipients, {result.recipients.filter((r) => r.alreadySent).length} already sent,{" "}
            {result.toSend} to send, {result.skipped.length} left out
            {result.mode === "send" && <>, {result.sent} sent, {result.failed.length} failed</>}.
          </p>
          {result.failed.length > 0 && (
            <FormError message={`${result.failed.length} failed`}>
              <ul className="mt-1 list-disc pl-5 font-normal">
                {result.failed.map((f) => (
                  <li key={f.email}>{f.email}: {f.error}</li>
                ))}
              </ul>
            </FormError>
          )}
          {result.skipped.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold">Left out ({result.skipped.length})</h3>
              <ul className="text-sm text-muted-foreground">
                {result.skipped.map((e) => (
                  <li key={e}>{e} <span className="text-xs">[left out]</span></li>
                ))}
              </ul>
            </div>
          )}
          {GROUPS.map(([source, label]) => {
            const rs = result.recipients.filter((r) => r.source === source);
            return (
              <div key={source}>
                <h3 className="text-sm font-semibold">{label} ({rs.length})</h3>
                <ul className="text-sm">
                  {rs.map((r) => (
                    <li key={r.email}>
                      {r.email}
                      {r.alreadySent && <span className="text-xs text-muted-foreground"> [already sent]</span>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
