// UI primitive: form error.
"use client";

import { useEffect, useRef } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Error summary for a form. Announced (`role="alert"`) and, when `focus` is
 * set, moved into focus so keyboard and screen-reader users land on it — the
 * Codex a11y contract. `children` can be a list of links that jump to fields.
 */
export function FormError({
  id,
  message,
  focus = false,
  className,
  children,
}: {
  id?: string;
  message: React.ReactNode;
  /** Focus the box when it mounts / the message changes. */
  focus?: boolean;
  className?: string;
  children?: React.ReactNode;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus, message]);

  return (
    <div
      ref={ref}
      id={id}
      role="alert"
      tabIndex={-1}
      className={cn(
        "flex gap-2.5 rounded-md border border-destructive-ink/25 bg-destructive-soft px-3.5 py-3 text-sm text-destructive-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-destructive-ink",
        className
      )}
    >
      <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{message}</p>
        {children}
      </div>
    </div>
  );
}
