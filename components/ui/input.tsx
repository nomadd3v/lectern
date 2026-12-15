// UI primitive: input.
import { cn } from "@/lib/utils";

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>): React.ReactElement {
  return (
    <input
      className={cn(
        "flex h-11 w-full rounded-[10px] border border-input bg-card px-3.5 py-1 text-[15px] shadow-[inset_0_1px_2px_rgb(28_27_34/0.03)] transition-colors placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25 aria-invalid:border-destructive aria-invalid:ring-destructive/15 disabled:cursor-not-allowed disabled:opacity-50 sm:h-[42px]",
        className
      )}
      {...props}
    />
  );
}
