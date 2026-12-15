// Component: setup checklist.
import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type ChecklistItem = {
  key: string;
  label: string;
  sub: string;
  done: boolean;
  optional?: boolean;
  /** Deep link to the tab that completes this step. Omit for steps with a custom action slot (e.g. "Go live"). */
  href?: string;
};

/**
 * Course Home's setup guide. Progress is entirely derived from the `items`
 * passed in (course/lesson/assignment/quiz/enrollment counts computed by the
 * caller) — there is no checklist table. The "Go live" row's action is a
 * caller-supplied slot (the `PublishCourse` dialog) rather than a plain link.
 */
export function SetupChecklist({
  items,
  goLiveSlot,
}: {
  items: ChecklistItem[];
  goLiveSlot?: React.ReactNode;
}): React.ReactElement {
  const done = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Setup guide</CardTitle>
        <CardDescription>
          {done} of {items.length} steps done — pick up wherever you like.
        </CardDescription>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y divide-border">
          {items.map((item) => (
            <li key={item.key} className="flex items-center gap-3 py-3">
              <span
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
                  item.done
                    ? "border-success bg-success/15 text-success"
                    : "border-border text-muted-foreground"
                )}
              >
                {item.done && <Check className="h-3.5 w-3.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {item.label}
                  {item.optional && (
                    <span className="ml-1 font-normal text-muted-foreground">
                      (optional)
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">{item.sub}</p>
              </div>
              {!item.done &&
                (item.key === "live" ? (
                  goLiveSlot
                ) : item.href ? (
                  <Link href={item.href}>
                    <Button size="sm" variant="outline">
                      Start
                    </Button>
                  </Link>
                ) : null)}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
