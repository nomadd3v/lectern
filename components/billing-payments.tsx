// Component: billing payments.
"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PayarcFields } from "@/components/payarc-fields";
import { termsLabel } from "@/lib/billing-terms";

/** One thing the student can pay for a course right now. */
export type CheckoutOption = {
  tier: "live" | "recorded";
  plan: "full" | "instalment";
  /** e.g. "Live, in full". */
  label: string;
  /** e.g. "$280". */
  amountLabel: string;
  /** Short explanation under the label (what it unlocks). */
  note: string;
};

export type CheckoutItem = {
  courseId: string;
  /** Card heading. */
  title: string;
  /** Sub-line under the heading. */
  detail: string;
  /** Everything for this course is paid. */
  paid: boolean;
  /** Progress line for an installment plan, e.g. "2 of 4 payments made". */
  progress?: string;
  /** A charge is in flight or awaiting reconciliation: block a second one. */
  pending?: boolean;
  /** What can be paid now. */
  options: CheckoutOption[];
  /** Shown when Live is not offered (join window closed). */
  notice?: string;
};

/**
 * Interactive billing surface (ADR-012 embedded rail). One card per billed course; each
 * option opens a single modal hosting one PayArc hosted-fields tokenizer (fixed element IDs,
 * so only one at a time) behind the required non-refundable acknowledgment, which is shown
 * BEFORE any payment and, for Live, includes the recording notice.
 *
 * Embedded checkout is offered when `clientId` is present; otherwise the buttons are
 * disabled and the page's "payment setup pending" banner explains why.
 */
export function BillingPayments({
  clientId,
  sdkUrl,
  fallbackUrl,
  courses,
}: {
  clientId: string;
  sdkUrl: string;
  /** When set, online payment is paused in favour of this external form (external giving-platform stopgap). */
  fallbackUrl: string;
  courses: CheckoutItem[];
}): React.ReactElement {
  const router = useRouter();
  const [active, setActive] = useState<{ item: CheckoutItem; option: CheckoutOption } | null>(null);
  const [terms, setTerms] = useState(false);
  const useFallback = fallbackUrl.length > 0;
  const enabled = !useFallback && clientId.length > 0;

  // Stable identity: PayarcFields re-initialises the tokenizer (wiping the card
  // being typed) whenever this changes.
  const onPaid = useCallback((): void => {
    setActive(null);
    setTerms(false);
    router.refresh();
  }, [router]);

  function open(item: CheckoutItem, option: CheckoutOption): void {
    setTerms(false);
    setActive({ item, option });
  }

  return (
    <>
      <div>
        <h2 className="mb-1 text-lg font-semibold">Course fees</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Every fee is non-refundable, including installments already paid. Paying by cash
          or check? Hand it to the seminary office.
        </p>
        {courses.length === 0 ? (
          <p className="rounded-md border border-border bg-muted/40 p-4 text-sm">
            None of your courses has an online course fee right now. If one
            does, it will appear here to pay.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {courses.map((course) => (
              <Card key={course.courseId} className="flex flex-col">
                <CardHeader>
                  <CardTitle className="text-base">{course.title}</CardTitle>
                  <CardDescription>{course.detail}</CardDescription>
                </CardHeader>
                <CardContent className="mt-auto flex flex-col gap-2">
                  {course.progress && <p className="text-sm font-medium">{course.progress}</p>}
                  {course.paid ? (
                    <Badge variant="success" className="w-fit">
                      Paid
                    </Badge>
                  ) : course.pending ? (
                    <Button disabled className="w-full">
                      Payment processing
                    </Button>
                  ) : (
                    <>
                      {course.options.map((o) => (
                        <div
                          key={`${o.tier}-${o.plan}`}
                          className="flex flex-col gap-1 rounded-md border border-border p-3"
                        >
                          <p className="text-sm font-medium">{o.label}</p>
                          <p className="text-xs text-muted-foreground">{o.note}</p>
                          <Button
                            disabled={!enabled}
                            className="mt-1 w-full"
                            onClick={() => open(course, o)}
                          >
                            {useFallback ? "Online payment coming soon" : `Pay ${o.amountLabel}`}
                          </Button>
                        </div>
                      ))}
                      {course.notice && (
                        <p className="text-xs text-muted-foreground">{course.notice}</p>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* One-at-a-time checkout modal (single tokenizer instance). */}
      {active && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setActive(null)}
        >
          <div
            className="w-full max-w-md rounded-lg border bg-card p-6 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold">{active.item.title}</h3>
                <p className="text-sm text-muted-foreground">
                  {active.option.label}: {active.option.amountLabel}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setActive(null)}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-3 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning-foreground">
              Every fee is non-refundable, including installments already paid.
            </p>
            <label className="mb-4 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={terms}
                onChange={(e) => setTerms(e.target.checked)}
              />
              <span>{termsLabel(active.option.tier)}</span>
            </label>
            <PayarcFields
              clientId={clientId}
              sdkUrl={sdkUrl}
              courseId={active.item.courseId}
              tier={active.option.tier}
              plan={active.option.plan}
              amountLabel={active.option.amountLabel}
              termsAccepted={terms}
              onPaid={onPaid}
            />
          </div>
        </div>
      )}
    </>
  );
}
