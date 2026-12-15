// Component: payment reverse.
"use client";

import { useState, useTransition } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reversePayment } from "@/lib/actions/payments";
import { useConfirm } from "@/components/ui/confirm-dialog";

/**
 * Admin-only reversal control on the payment history row (ADR-002: the row is
 * never deleted — it moves to 'refunded'). Void and refund are the same button
 * because PayArc decides which applies: void before the batch, refund after.
 *
 * Deliberately noisy on failure — a reversal that PayArc rejected must not look
 * like it worked.
 */
export function PaymentReverse({
  paymentId,
  amountLabel,
}: {
  paymentId: string;
  amountLabel: string;
}): React.ReactElement {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  return (
    <div className="flex flex-col items-end gap-1">
      {dialog}
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={async () => {
          const ok = await confirm({
            title: `Reverse ${amountLabel}?`,
            description:
              "This refunds or voids the charge at PayArc and cannot be undone from here.",
            confirmLabel: "Reverse payment",
          });
          if (!ok) return;
          setResult(null);
          start(async () => {
            const res = await reversePayment(paymentId);
            setResult(
              res.ok
                ? `Reversed (${res.via === "void" ? "voided" : "refunded"}).`
                : `Failed — ${res.message}`
            );
          });
        }}
      >
        <Undo2 className="h-4 w-4" />
        {pending ? "Reversing…" : "Reverse"}
      </Button>
      {result && (
        <span
          className={
            result.startsWith("Reversed")
              ? "text-xs text-success"
              : "text-xs text-destructive"
          }
        >
          {result}
        </span>
      )}
    </div>
  );
}
