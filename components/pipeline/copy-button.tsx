// Component: copy button.
"use client";

import { useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";

/** Copies `value` to the clipboard and says "Copied" for two seconds. `path` values resolve against this site. */
export function CopyButton({
  value,
  label,
  isPath,
  ...props
}: { value: string; label: string; isPath?: boolean } & Omit<ButtonProps, "onClick" | "children">): React.ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      {...props}
      onClick={async () => {
        const text = isPath ? `${window.location.origin}${value}` : value;
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          window.prompt("Copy this:", text);
        }
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}
