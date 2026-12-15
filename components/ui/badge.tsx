import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Status chip. Tinted variants pair an AA-safe ink with a soft fill and lead
 * with a dot (`before:`) so state never rides on colour alone — the word is
 * always there too. `dot={false}` drops the dot for counts and labels.
 */
const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border border-transparent px-2.5 py-0.5 text-xs font-semibold leading-4 whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-primary-soft text-primary-ink",
        outline: "border-border text-foreground",
        neutral: "bg-muted text-foreground",
        success: "bg-success-soft text-success-ink",
        warning: "bg-warning-soft text-warning-ink",
        info: "bg-info-soft text-info-ink",
        destructive: "bg-destructive-soft text-destructive-ink",
      },
      dot: {
        true: "before:h-1.5 before:w-1.5 before:shrink-0 before:rounded-full before:bg-current",
        false: "",
      },
    },
    defaultVariants: { variant: "default", dot: false },
  }
);

const DOT_VARIANTS = new Set(["success", "warning", "info", "destructive"]);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({
  className,
  variant,
  dot,
  ...props
}: BadgeProps): React.ReactElement {
  const showDot = dot ?? DOT_VARIANTS.has(variant ?? "default");
  return (
    <span
      className={cn(badgeVariants({ variant, dot: showDot }), className)}
      {...props}
    />
  );
}
