import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One voice for "nothing here yet": icon tile, short title, one sentence, and
 * (for staff) the one action that fills it. Props for ordinary pages; children
 * (`EmptyStateTitle` / `EmptyStateBody`) for managed-copy pages, whose text
 * must stay literal JSX children for the managed-content walker.
 */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  className,
  children,
}: {
  icon?: LucideIcon;
  title?: React.ReactNode;
  body?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-2 px-6 py-10 text-center",
        className
      )}
    >
      {Icon && (
        <span
          aria-hidden
          className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary-ink"
        >
          <Icon className="h-5 w-5" />
        </span>
      )}
      {title !== undefined && <EmptyStateTitle>{title}</EmptyStateTitle>}
      {body !== undefined && <EmptyStateBody>{body}</EmptyStateBody>}
      {children}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function EmptyStateTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): React.ReactElement {
  return (
    <p
      className={cn("font-display text-base font-bold text-foreground", className)}
      {...props}
    />
  );
}

export function EmptyStateBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): React.ReactElement {
  return (
    <p
      className={cn("max-w-[36ch] text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}
