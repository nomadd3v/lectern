// Component: person row.
"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Mail, MessageSquare, Phone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmButton } from "@/components/confirm-button";
import { CopyButton } from "@/components/pipeline/copy-button";
import { LogContactForm } from "@/components/pipeline/log-contact-form";
import { QuickLog } from "@/components/pipeline/quick-log";
import { SendApplyLinkButton } from "@/components/pipeline/send-apply-link-button";
import { archiveLead, restoreLead } from "@/lib/actions/pipeline";
import { archiveUser, restoreUser } from "@/lib/actions/admin";
import { railOf, rowSummary, STAGE_LABELS, timelineEntries, type PipelineRow, type Rail, type Stage } from "@/lib/pipeline";
import { cn } from "@/lib/utils";

const STAGE_VARIANT: Record<Stage, "info" | "warning" | "success" | "neutral" | "destructive" | "secondary"> = {
  asked: "neutral", started: "info", applied: "warning", accepted: "secondary", paid: "success",
  enrolled: "success", signed_up: "neutral", dropped: "destructive", archived: "neutral",
};
const RAIL: Record<Rail, string> = {
  warning: "border-l-warning-ink", info: "border-l-info-ink", success: "border-l-success-ink", none: "border-l-transparent",
};
const LEAD_TONE: Record<Rail, string> = {
  warning: "font-semibold text-warning-ink", info: "font-semibold text-info-ink", success: "font-semibold text-success-ink", none: "font-semibold",
};

const link = "inline-flex min-h-11 items-center text-sm font-medium text-primary-ink underline-offset-4 hover:underline";
const iconBtn = buttonVariants({ variant: "outline", size: "icon" }) + " h-11 w-11";

function ArchiveForm({ r, primary }: { r: PipelineRow; primary?: boolean }): React.ReactElement {
  return (
    <form action={r.profileId ? archiveUser : archiveLead}>
      {r.profileId ? <input type="hidden" name="userId" value={r.profileId} /> : <input type="hidden" name="email" value={r.email} />}
      <ConfirmButton
        size={primary ? "touch" : "default"}
        variant={primary ? "destructive" : "ghost"}
        className={primary ? undefined : "min-h-11 text-destructive-ink"}
        message={`Archive ${r.name}? They will be hidden from the pipeline${r.profileId ? " and lose access" : ""}. This does not stop the weekly emails (unsubscribing does). You can restore them from Closed.`}
        confirmLabel="Archive"
      >
        Archive<span className="sr-only"> {r.name}</span>
      </ConfirmButton>
    </form>
  );
}

/** The one collapsed-row action. Leads: Call (or Email with no phone). Later stages: the next step. */
function RowAction({ r, onReach }: { r: PipelineRow; onReach: (channel: string) => void }): React.ReactElement {
  const a = r.nextAction;
  if (r.stage === "asked" || r.stage === "started") {
    return (
      <div className="flex items-center gap-2">
        {r.phone ? (
          <a href={`tel:${r.phone}`} onClick={() => onReach("call")} className={buttonVariants({ variant: "secondary", size: "touch" })}>
            <Phone className="h-4 w-4" aria-hidden /> Call<span className="sr-only"> {r.name}</span>
          </a>
        ) : (
          <a href={`mailto:${r.email}`} onClick={() => onReach("email")} className={buttonVariants({ variant: "secondary", size: "touch" })}>
            <Mail className="h-4 w-4" aria-hidden /> Email<span className="sr-only"> {r.name}</span>
          </a>
        )}
        {r.phone && (
          <>
            <a href={`sms:${r.phone}`} onClick={() => onReach("text")} aria-label={`Text ${r.name}`} className={cn(iconBtn, "hidden sm:inline-flex")}>
              <MessageSquare className="h-4 w-4" aria-hidden />
            </a>
            <a href={`mailto:${r.email}`} onClick={() => onReach("email")} aria-label={`Email ${r.name}`} className={cn(iconBtn, "hidden sm:inline-flex")}>
              <Mail className="h-4 w-4" aria-hidden />
            </a>
          </>
        )}
      </div>
    );
  }
  switch (a.kind) {
    case "restore":
      return (
        <form action={r.profileId ? restoreUser : restoreLead}>
          {r.profileId ? <input type="hidden" name="userId" value={r.profileId} /> : <input type="hidden" name="email" value={r.email} />}
          <Button type="submit" size="touch">Restore<span className="sr-only"> {r.name}</span></Button>
        </form>
      );
    case "archive":
      return <ArchiveForm r={r} primary />;
    case "send_apply_link":
    case "copy_apply_link":
      return <span />; // only asked/started carry these, and they return above
    default:
      return (
        <Link href={a.href} className={buttonVariants({ size: "touch" })}>
          {a.label}<span className="sr-only"> for {r.name}</span>
        </Link>
      );
  }
}

export function PersonRow({
  r, eventsReady, today, now, showStage,
}: { r: PipelineRow; eventsReady: boolean; today: string; now: number; showStage: boolean }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [noteChannel, setNoteChannel] = useState("call");
  const rail = railOf(r);
  const { lead, rest } = rowSummary(r, now);
  const timeline = timelineEntries(r);
  const canArchive = ["asked", "started", "signed_up"].includes(r.stage);
  const reach = (channel: string): void => { if (eventsReady) setPrompt(channel); };
  const chip = r.emails.unsubscribed
    ? <Badge variant="destructive">Unsubscribed</Badge>
    : showStage
      ? <Badge variant={STAGE_VARIANT[r.stage]} dot>{STAGE_LABELS[r.stage]}{r.subLabel ? `: ${r.subLabel}` : ""}</Badge>
      : r.internal ? <Badge variant="neutral">Test or staff</Badge> : null;

  return (
    <li className={cn("border-l-[3px]", RAIL[rail])}>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary
          className="flex min-h-16 cursor-pointer list-none items-center gap-2 py-2 pl-3 pr-1 marker:hidden [&::-webkit-details-marker]:hidden"
          onClick={(e) => {
            // Clicks on the action area must not toggle the row.
            if ((e.target as HTMLElement).closest("[data-action]")) return;
            e.preventDefault();
            setOpen((v) => !v);
          }}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 truncate font-display text-base font-bold">{r.name}</span>
              {chip && <span className="hidden shrink-0 sm:inline-flex">{chip}</span>}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              <span className={LEAD_TONE[rail]}>{lead}</span>
              {rest.map((x) => ` · ${x}`).join("")}
            </p>
          </div>
          <div data-action className="shrink-0">
            <RowAction r={r} onReach={reach} />
          </div>
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground">
            <ChevronDown className={cn("h-5 w-5 transition-transform", open && "rotate-180")} />
          </span>
        </summary>

        <div className="flex flex-col gap-3 bg-canvas px-4 pb-4 pt-3">
          <div className="flex flex-col">
            <CopyButton value={r.email} label={r.email} variant="ghost" className="min-h-11 w-full justify-start px-0 font-normal" />
            {r.phone && <CopyButton value={r.phone} label={r.phone} variant="ghost" className="min-h-11 w-full justify-start px-0 font-normal" />}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {r.phone ? (
              <a href={`tel:${r.phone}`} onClick={() => reach("call")} className={buttonVariants({ variant: "outline", size: "touch" }) + " px-2"}>
                <Phone className="h-4 w-4" aria-hidden /> Call
              </a>
            ) : <span />}
            {r.phone ? (
              <a href={`sms:${r.phone}`} onClick={() => reach("text")} className={buttonVariants({ variant: "outline", size: "touch" }) + " px-2"}>
                <MessageSquare className="h-4 w-4" aria-hidden /> Text
              </a>
            ) : <span />}
            <a href={`mailto:${r.email}`} onClick={() => reach("email")} className={buttonVariants({ variant: "outline", size: "touch" }) + " px-2"}>
              <Mail className="h-4 w-4" aria-hidden /> Email
            </a>
          </div>

          {timeline.length > 0 && <p className="text-sm text-foreground-soft">{timeline.map((t) => t.label).join(" · ")}</p>}
          {r.heardAbout && <p className="text-xs text-muted-foreground">Heard about us: {r.heardAbout}</p>}
          {r.stage === "enrolled" && (
            <p className="text-xs text-muted-foreground">{r.paidCount > 0 ? `Paid${r.paidCount > 1 ? ` x${r.paidCount}` : ""}` : "No payment on file"}</p>
          )}

          {eventsReady && (
            <div className="rounded-[10px] border border-border bg-card p-3.5">
              <p className="mb-2 text-sm font-semibold">Log contact</p>
              <LogContactForm key={noteChannel} email={r.email} today={today} initialChannel={noteChannel} />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4">
            {r.stage === "started" && r.profileId && eventsReady && !r.emails.unsubscribed && (
              <SendApplyLinkButton email={r.email} label="Send apply link" />
            )}
            {r.applicationId && r.nextAction.kind !== "open_application" && (
              <Link className={link} href={`/admin/applications/${r.applicationId}`}>
                {r.stage === "accepted" ? "Send payment link" : "Open application"}
              </Link>
            )}
            {r.profileId && <Link className={link} href="/admin/users">Open in Users</Link>}
            {canArchive && <div className="ml-auto"><ArchiveForm r={r} /></div>}
          </div>
        </div>
      </details>
      {prompt && eventsReady && (
        <QuickLog
          key={prompt}
          email={r.email}
          channel={prompt}
          today={today}
          onDismiss={() => setPrompt(null)}
          onAddNote={() => { setNoteChannel(prompt); setPrompt(null); setOpen(true); }}
        />
      )}
    </li>
  );
}
