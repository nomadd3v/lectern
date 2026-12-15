import { cn } from "@/lib/utils";

/**
 * Form label. `required` prints a visible "Required" hint on the right — the
 * red asterisk alone was invisible to screen readers and colour-blind users.
 */
export function Label({
  className,
  required = false,
  children,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement> & {
  required?: boolean;
}): React.ReactElement {
  return (
    <label
      className={cn(
        "flex items-baseline justify-between gap-3 text-[13.5px] font-semibold leading-none text-foreground-soft peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
        className
      )}
      {...props}
    >
      <span className="min-w-0">{children}</span>
      {required && (
        <span className="shrink-0 text-xs font-normal text-muted-foreground">
          Required
        </span>
      )}
    </label>
  );
}
