import type { BadgeProps } from "@/components/ui/badge";

/**
 * One vocabulary for course status everywhere staff see a badge —
 * teachers should never read the raw enum (plain-language sweep, P1.5).
 */
export const courseStatusBadge: Record<
  string,
  { label: string; variant: BadgeProps["variant"] }
> = {
  draft: { label: "Hidden", variant: "outline" },
  published: { label: "Published", variant: "success" },
  archived: { label: "Archived", variant: "secondary" },
};
