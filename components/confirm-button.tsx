// Component: confirm button.
"use client";

import { useRef, useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  ConfirmDialog,
  type ConfirmDialogOptions,
} from "@/components/ui/confirm-dialog";

/**
 * Destructive submit button that asks for confirmation (in a real dialog, not
 * `window.confirm`) before letting the surrounding server-action <form>
 * submit. Drop-in for bare submit buttons: `message` is the question; add
 * `description` / `objectName` / `confirmLabel` to name the consequence.
 */
const VERBS = ["Delete", "Remove", "Revoke", "Reject", "Decline", "Drop", "End"];

/** "Remove “X”? Its items keep…" → title "Remove “X”?", description "Its items keep…". */
function splitMessage(message: string): { title: string; rest?: string } {
  const i = message.indexOf("? ");
  if (i === -1) return { title: message };
  return { title: message.slice(0, i + 1), rest: message.slice(i + 2).trim() };
}

export function ConfirmButton({
  message,
  description,
  objectName,
  confirmLabel,
  tone,
  children,
  ...props
}: {
  message: string;
} & Partial<Omit<ConfirmDialogOptions, "title">> &
  ButtonProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const { title, rest } = splitMessage(message);
  const verb = VERBS.find((v) => title.startsWith(v));
  const label =
    confirmLabel ??
    (typeof children === "string" ? children : (verb ?? "Confirm"));

  return (
    <>
      <Button
        ref={ref}
        type="submit"
        variant="destructive"
        onClick={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
        {...props}
      >
        {children}
      </Button>
      <ConfirmDialog
        open={open}
        title={title}
        description={
          description ?? rest ?? "This can’t be undone from within the app."
        }
        objectName={objectName}
        confirmLabel={label}
        tone={tone}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          // Submit with this button as the submitter so React runs the
          // form's server action exactly as a plain click would have.
          ref.current?.form?.requestSubmit(ref.current);
        }}
      />
    </>
  );
}
