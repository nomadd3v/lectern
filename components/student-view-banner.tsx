// Component: student view banner.
"use client";

import { usePathname } from "next/navigation";
import { EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exitStudentView } from "@/lib/actions/view-mode";

/**
 * Global view-as-student indicator (ADR-004): the cookie is app-wide, so the
 * reminder must be too. Course pages render their own richer banner in the
 * course layout, so this one hides itself there.
 */
export function StudentViewBanner(): React.ReactElement | null {
  const pathname = usePathname();
  if (/^\/courses\/[^/]+/.test(pathname)) return null;
  return (
    <div className="mb-6 flex items-center justify-between gap-4 rounded-lg border border-amber-500/50 bg-amber-500/10 px-4 py-2 text-sm print:hidden">
      <span>Viewing as a student — staff views are hidden until you exit.</span>
      <form action={exitStudentView}>
        <input type="hidden" name="returnTo" value={pathname} />
        <Button size="sm" variant="outline" type="submit">
          <EyeOff className="h-4 w-4" />
          Exit student view
        </Button>
      </form>
    </div>
  );
}
