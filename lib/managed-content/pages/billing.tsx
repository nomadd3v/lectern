// Default editable copy for the billing page (overridable by staff via managed content).
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PageHeader,
  PageHeaderKicker,
  PageHeaderLede,
  PageHeaderTitle,
} from "@/components/page-header";

/**
 * Static, managed copy for /billing (tuition).
 *
 * The transient result banners (error / paid / pending) and the payment widget
 * itself stay dynamic. The "not set up yet" notice IS managed copy — it is the
 * sentence a real student is most likely to read while PayArc is dark, and the
 * one the office will want to reword.
 */
export function billingCopy(opts?: {
  bannersSlot?: ReactNode;
  showNotConfigured?: boolean;
  paymentsSlot?: ReactNode;
  showHistory?: boolean;
  historySlot?: ReactNode;
  showSubscriptions?: boolean;
  subscriptionsSlot?: ReactNode;
  showElection?: boolean;
  electionSlot?: ReactNode;
}): ReactNode {
  const {
    bannersSlot,
    showNotConfigured = true,
    paymentsSlot,
    showHistory = true,
    historySlot,
    showSubscriptions = false,
    subscriptionsSlot,
    showElection = false,
    electionSlot,
  } = opts ?? {};

  return (
    <div className="flex flex-col gap-8">
      <PageHeader>
        <PageHeaderKicker>Seminary</PageHeaderKicker>
        <PageHeaderTitle>Tuition &amp; Billing</PageHeaderTitle>
        <PageHeaderLede>
          Pay for each course in full or in four installments. Every fee is
          non-refundable, including installments already paid.
        </PageHeaderLede>
      </PageHeader>

      <Slot node={bannersSlot} />

      {showNotConfigured && (
        <p className="rounded-md border border-amber-400/60 bg-amber-400/10 px-4 py-3 text-sm">
          🚧 Online payment isn&apos;t set up yet. When it&apos;s live
          you&apos;ll be able to pay here; for now, the seminary office will
          share payment instructions.
        </p>
      )}

      {showElection && (
        <Card>
          <CardHeader>
            <CardTitle>Paying by Check or Cash?</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-muted-foreground">
              Paying by card? Skip this &mdash; just use the Pay buttons
              below. If you&apos;re paying by check or cash, tell the seminary
              office what you&apos;re paying for so we know what to expect.
            </p>
            <div className="mb-4 rounded-md border border-border bg-muted/40 p-4 text-sm">
              <p className="font-medium">Paying by check or cash</p>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
                <li>Make checks payable to <strong>Example Church</strong>.</li>
                <li>
                  Mail it to Example Church, 100 Main Street, Anytown,
                  SC 00000, or give it to <strong>the client</strong> at
                  the church office.
                </li>
                <li>
                  Tell the office whether you are taking the course Live or Recorded.
                </li>
              </ul>
            </div>
            <Slot node={electionSlot} />
          </CardContent>
        </Card>
      )}

      <Slot node={paymentsSlot} />

      {showSubscriptions && (
        <Card>
          <CardHeader>
            <CardTitle>Course Fees</CardTitle>
          </CardHeader>
          <CardContent>
            <Slot node={subscriptionsSlot} />
          </CardContent>
        </Card>
      )}

      {showHistory && (
        <Card>
          <CardHeader>
            <CardTitle>Payment History</CardTitle>
          </CardHeader>
          <CardContent>
            <Slot node={historySlot} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
