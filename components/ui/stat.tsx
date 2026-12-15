import { cn } from "@/lib/utils";

/**
 * Stat tile (mockups 02/07/13): small uppercase label, big Lato number, one
 * muted line or link underneath. `tone="warning"` tints the number amber for
 * counts that need someone's attention.
 */
export function Stat({
  label,
  value,
  sub,
  tone = "default",
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: "default" | "warning" | "success";
  className?: string;
}): React.ReactElement {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-[14px] border border-border/80 bg-card px-5 py-4 shadow-card",
        className
      )}
    >
      <p className="text-[11.5px] font-bold uppercase leading-snug tracking-[0.08em] text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "font-display text-[26px] font-black leading-none tracking-[-0.01em] tabular-nums",
          tone === "warning" && "text-warning-ink",
          tone === "success" && "text-success-ink"
        )}
      >
        {value}
      </p>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

export function StatRow({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.ReactElement {
  return (
    <div
      className={cn("grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4", className)}
      {...props}
    />
  );
}
