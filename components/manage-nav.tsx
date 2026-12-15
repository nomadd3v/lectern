// Component: manage nav.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const tabs = [
  { slug: "", label: "Home" },
  { slug: "/lessons", label: "Lessons" },
  { slug: "/assignments", label: "Assignments" },
  { slug: "/quizzes", label: "Quizzes" },
  { slug: "/resources", label: "Resources" },
  { slug: "/import", label: "Import" },
  { slug: "/announcements", label: "Announcements" },
  { slug: "/gradebook", label: "Gradebook" },
  { slug: "/categories", label: "Weighting" },
  { slug: "/roster", label: "Roster" },
  { slug: "/settings", label: "Settings" },
];

/** Pill tabs for the course manage area — with an active state and focus ring. */
export function ManageNav({ courseId }: { courseId: string }): React.ReactElement {
  const pathname = usePathname();
  const base = `/courses/${courseId}/manage`;
  const ref = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({
      left: el.scrollLeft > 4,
      right: el.scrollWidth - el.scrollLeft - el.clientWidth > 4,
    });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Bring the active tab into view (scroll the strip only, not the page).
    const active = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (active) {
      el.scrollLeft = Math.max(
        0,
        active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2,
      );
    }
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pathname, update]);
  return (
    <div className="relative">
    <nav
      ref={ref}
      onScroll={update}
      aria-label="Manage course"
      className="relative flex gap-1 overflow-x-auto rounded-lg bg-muted p-1 text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((tab) => {
        const href = `${base}${tab.slug}`;
        const active =
          tab.slug === "" ? pathname === base : pathname.startsWith(href);
        return (
          <Link
            key={tab.slug}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "focus-ring whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors focus-visible:outline-offset-[-2px]",
              active
                ? "bg-card text-primary-ink shadow-sm"
                : "text-muted-foreground hover:bg-card hover:text-foreground"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 w-10 rounded-l-lg bg-gradient-to-r from-muted via-muted/80 to-transparent transition-opacity",
          edges.left ? "opacity-100" : "opacity-0",
        )}
      />
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 right-0 w-10 rounded-r-lg bg-gradient-to-l from-muted via-muted/80 to-transparent transition-opacity",
          edges.right ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}
