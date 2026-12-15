// Component: guide link.
import Link from "next/link";
import { CircleHelp } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Small contextual "How does this work?" link into the Staff Guide. Server
 * component; place it on staff-only pages (the guide itself is staff-gated).
 */
export function GuideLink({
  slug,
  label = "How does this work?",
  className,
}: {
  slug: string;
  label?: string;
  className?: string;
}): React.ReactElement {
  return (
    <Link
      href={`/help/${slug}`}
      className={cn(
        "focus-ring inline-flex w-fit items-center gap-1.5 rounded-sm text-[13px] font-semibold text-primary-ink underline underline-offset-4",
        className,
      )}
    >
      <CircleHelp aria-hidden className="h-4 w-4" />
      {label}
    </Link>
  );
}
