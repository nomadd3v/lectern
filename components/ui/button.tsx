// UI primitive: button.
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-[12px] font-semibold tracking-[0.005em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-50 whitespace-nowrap",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-press hover:bg-primary-hover active:translate-y-1 active:shadow-none",
        secondary: "bg-primary-soft text-primary-ink hover:bg-primary-soft-2",
        outline: "border border-border-strong bg-card text-foreground shadow-[0_1px_2px_rgb(28_27_34/0.04)] hover:bg-muted",
        ghost: "text-foreground-soft hover:bg-muted",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[0_4px_0_#7f1d1d] hover:bg-destructive-ink active:translate-y-1 active:shadow-none",
      },
      size: {
        /* 40px — the desktop default */
        default: "h-10 px-[18px] py-2 text-sm",
        /* 32px — dense table rows only; never the sole target on a phone */
        sm: "h-[34px] rounded-[10px] px-3 text-[13px]",
        lg: "h-[46px] rounded-[14px] px-6 text-[15px]",
        /* 44px — primary actions that will be tapped */
        touch: "h-11 rounded-[14px] px-5 text-[15px]",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** React 19: `ref` is an ordinary prop; forwarded straight to the <button>. */
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({
  className,
  variant,
  size,
  ...props
}: ButtonProps): React.ReactElement {
  return (
    <button
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { buttonVariants };
