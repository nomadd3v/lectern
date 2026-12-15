// UI primitive: avatar.
import { cn } from "@/lib/utils";

export function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Initials disc — soft purple by default, solid for the signed-in user. */
export function Avatar({
  name,
  size = "md",
  solid = false,
  className,
}: {
  name: string | null | undefined;
  size?: "sm" | "md";
  solid?: boolean;
  className?: string;
}): React.ReactElement {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold",
        size === "sm" ? "h-6 w-6 text-[10px]" : "h-8 w-8 text-[11px]",
        solid
          ? "bg-gradient-to-br from-primary to-[#3d0bb0] text-white"
          : "bg-primary-soft text-primary-ink",
        className
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
