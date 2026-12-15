// Component: application outcome.
import Link from "next/link";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * The three post-decision panels an applicant can land on. Extracted so the
 * admin preview (ADR-019) renders the SAME markup the applicant gets — a
 * preview that reimplements the page is a preview that lies.
 */
export function ApplicationOutcome({
  state,
  name,
  justSubmitted = false,
  uploadSlot,
  amendHref,
}: {
  state: "submitted" | "accepted" | "rejected";
  name: string;
  justSubmitted?: boolean;
  /** When admissions still needs a document, the page passes the uploader here. */
  uploadSlot?: React.ReactNode;
  /** When set, an "update your application" link is shown (submitted/accepted). */
  amendHref?: string;
}): React.ReactElement {
  const amendLink = amendHref ? (
    <p className="mt-4 text-sm">
      <Link href={amendHref} className="text-muted-foreground underline underline-offset-4">
        Need to update your application?
      </Link>
    </p>
  ) : null;
  if (state === "submitted") {
    return (
      <div className="mx-auto max-w-md text-center">
        <Clock className="mx-auto h-10 w-10 text-primary" />
        <h1 className="mt-4 font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">
          {justSubmitted ? "Application submitted!" : "Application received"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          Thanks, {name}! The admissions team will review your application and
          follow up by email.
        </p>
        {uploadSlot}
        {amendLink}
      </div>
    );
  }

  if (state === "accepted") {
    return (
      <div className="mx-auto max-w-md text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
        <h1 className="mt-4 font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">You&apos;ve been accepted!</h1>
        <p className="mt-2 text-muted-foreground">
          Welcome to Example Seminary — you now have student access.
        </p>
        {uploadSlot ? (
          <p className="mt-4 text-sm text-muted-foreground">
            One thing still outstanding — please add it below.
          </p>
        ) : null}
        {uploadSlot}
        {amendLink}
        <Link href="/dashboard" className="mt-6 inline-block">
          <Button>Go to dashboard</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md text-center">
      <XCircle className="mx-auto h-10 w-10 text-muted-foreground" />
      <h1 className="mt-4 font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Application decision</h1>
      <p className="mt-2 text-muted-foreground">
        After prayerful review, we&apos;re not able to offer admission at this
        time. We&apos;re grateful for your interest in Example Seminary and
        encourage you to stay connected with Example Church.
      </p>
    </div>
  );
}
