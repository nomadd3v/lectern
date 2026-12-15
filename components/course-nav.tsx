// Component: course nav.
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function CourseNav({
  courseId,
  canManage,
  catalogOnly = false,
}: {
  courseId: string;
  canManage: boolean;
  /** Browsing the catalog without an enrollment — syllabus only. */
  catalogOnly?: boolean;
}): React.ReactElement {
  const pathname = usePathname();
  const base = `/courses/${courseId}`;

  const tabs = catalogOnly
    ? [
        { href: base, label: "Overview", exact: true },
        { href: `${base}/resources`, label: "Resources" },
      ]
    : [
        { href: base, label: "Overview", exact: true },
        { href: `${base}/assignments`, label: "Assignments" },
        { href: `${base}/quizzes`, label: "Quizzes" },
        { href: `${base}/resources`, label: "Resources" },
        { href: `${base}/discussions`, label: "Discussions" },
        { href: `${base}/grades`, label: "Grades" },
        ...(canManage ? [{ href: `${base}/manage`, label: "Manage" }] : []),
      ];

  const isActive = (tab: { href: string; exact?: boolean }): boolean =>
    tab.exact
      ? pathname === tab.href || pathname.startsWith(`${base}/lessons`)
      : pathname.startsWith(tab.href);

  // Below sm the seven tabs collapse to Overview / Work / Grades (+ Manage);
  // "Work" opens a secondary row with the four coursework tabs.
  const work = catalogOnly
    ? []
    : tabs.filter((t) =>
        ["assignments", "quizzes", "resources", "discussions"].some(
          (seg) => t.href === `${base}/${seg}`
        )
      );
  const workActive = work.some((t) => isActive(t));
  const primary = catalogOnly
    ? tabs
    : [
        tabs[0],
        { href: `${base}/assignments`, label: "Work", work: true },
        ...tabs.filter(
          (t) => t.href === `${base}/grades` || t.href === `${base}/manage`
        ),
      ];

  return (
    <>
      <nav
        aria-label="Course"
        className={cn(ROW, "max-sm:hidden")}
      >
        {tabs.map((tab) => (
          <Tab key={tab.href} href={tab.href} active={isActive(tab)}>
            {tab.label}
          </Tab>
        ))}
      </nav>

      <nav aria-label="Course" className="sm:hidden">
        <div className={cn(ROW, "justify-between")}>
          {primary.map((tab) => {
            const active = "work" in tab ? workActive : isActive(tab);
            return (
              <Tab
                key={tab.label}
                href={tab.href}
                active={active}
                // Work is a group, not the page itself
                current={"work" in tab ? "true" : "page"}
                className="flex-1 justify-center"
              >
                {tab.label}
              </Tab>
            );
          })}
        </div>
        {workActive && (
          <div className="mt-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {work.map((tab) => {
              const active = isActive(tab);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "focus-ring inline-flex min-h-9 items-center whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors",
                    active
                      ? "border-primary bg-primary-soft font-semibold text-primary-ink"
                      : "border-border text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab.label}
                </Link>
              );
            })}
          </div>
        )}
      </nav>
    </>
  );
}

const ROW =
  "mt-4 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

function Tab({
  href,
  active,
  current = "page",
  className,
  children,
}: {
  href: string;
  active: boolean;
  current?: "page" | "true";
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <Link
      href={href}
      aria-current={active ? current : undefined}
      className={cn(
        "focus-ring inline-flex min-h-11 items-center whitespace-nowrap rounded-[12px] border-[1.5px] px-3.5 text-sm font-semibold transition-colors",
        active
          ? "border-foreground bg-foreground text-white"
          : "border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground",
        className
      )}
    >
      {children}
    </Link>
  );
}
