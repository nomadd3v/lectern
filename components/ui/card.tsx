// UI primitive: card.
import { cn } from "@/lib/utils";

type DivProps = React.HTMLAttributes<HTMLDivElement>;

export function Card({ className, ...props }: DivProps): React.ReactElement {
  return (
    <div
      className={cn(
        "rounded-[20px] border-[1.5px] border-border bg-card text-card-foreground shadow-card",
        className
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: DivProps): React.ReactElement {
  return (
    <div className={cn("flex flex-col gap-1 px-6 py-5 not-last:pb-0", className)} {...props} />
  );
}

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>): React.ReactElement {
  return (
    <h3
      className={cn("font-display text-[16.5px] font-bold leading-tight", className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): React.ReactElement {
  return (
    <p className={cn("text-[13.5px] text-muted-foreground", className)} {...props} />
  );
}

export function CardContent({
  className,
  ...props
}: DivProps): React.ReactElement {
  return (
    <div
      data-slot="card-content"
      className={cn("px-6 pb-6 pt-4", className)}
      {...props}
    />
  );
}

export function CardFooter({
  className,
  ...props
}: DivProps): React.ReactElement {
  return (
    <div className={cn("flex items-center px-6 pb-6 pt-0", className)} {...props} />
  );
}
