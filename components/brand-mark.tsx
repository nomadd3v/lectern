import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The brand mark (same mark as the host platform tenant: transparent,
 * square, reads on light and dark). `plate` sits it on a frosted chip so it
 * has a defined footprint in headers and on the dark sidebar.
 *
 * On a plate the emblem fills the card (minus a hairline of padding) — sizing
 * lives on the plate, so `className="h-12 w-12"` means a 12-unit mark, not a
 * 12-unit card around a fixed 6-unit mark.
 */
export function BrandMark({
  className,
  plate = false,
}: {
  className?: string;
  plate?: boolean;
}): React.ReactElement {
  const img = (
    <Image
      src="/brand/logo-mark.webp"
      alt="Example Seminary"
      width={128}
      height={128}
      className={cn(
        "object-contain",
        plate ? "h-full w-full" : cn("h-6 w-6", className)
      )}
      priority
    />
  );

  if (!plate) return img;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl bg-[var(--g-plate,rgb(255_255_255/0.1))] p-1 ring-1 ring-white/20",
        className
      )}
    >
      {img}
    </span>
  );
}
