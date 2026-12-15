// Component: app sidebar.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award,
  BarChart3,
  BookMarked,
  BookOpen,
  CircleHelp,
    ClipboardList,
  CreditCard,
  FileArchive,
  FileText,
  Filter,
  GraduationCap,
  Landmark,
  LayoutDashboard,
  Map,
  Megaphone,
  Receipt,
  Menu,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandMark } from "@/components/brand-mark";
import { initialsOf } from "@/components/ui/avatar";

type NavItem = {
  href: string;
  label: string;
  icon: React.ReactNode;
  tourId?: string;
  /** Only shown when the matching AppSidebar flag is true. */
  gate?: "terms";
};

const mainNav: NavItem[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    icon: <LayoutDashboard className="h-4 w-4" />,
  },
  {
    href: "/courses",
    label: "Courses",
    icon: <BookOpen className="h-4 w-4" />,
    tourId: "nav-courses",
  },
  {
    href: "/grades",
    label: "My Grades",
    icon: <GraduationCap className="h-4 w-4" />,
  },
  {
    href: "/transcripts",
    label: "Transcripts",
    icon: <FileText className="h-4 w-4" />,
  },
  {
    href: "/certificates",
    label: "Certificates",
    icon: <Award className="h-4 w-4" />,
  },
];

// The seminary itself — who we are, what we hold, what it costs.
const seminaryNav: NavItem[] = [
  { href: "/about", label: "About", icon: <Landmark className="h-4 w-4" /> },
  {
    href: "/what-we-believe",
    label: "What We Believe",
    icon: <BookMarked className="h-4 w-4" />,
  },
  {
    href: "/billing",
    label: "Tuition & Billing",
    icon: <CreditCard className="h-4 w-4" />,
    tourId: "nav-billing",
  },
];

// Staff-wide (admins + instructors) — admissions opened to all staff (027);
// student users, cohorts, and the grading scale followed (028); announcements
// were already requireStaff. Instructors see the Users page student-scoped.
const staffNav: NavItem[] = [
  { href: "/admin/users", label: "Users", icon: <Users className="h-4 w-4" /> },
  {
    href: "/admin/applications",
    label: "Applications",
    icon: <ClipboardList className="h-4 w-4" />,
    tourId: "nav-applications",
  },
  {
    href: "/admin/cohorts",
    label: "Terms",
    icon: <UsersRound className="h-4 w-4" />,
    tourId: "nav-cohorts",
    gate: "terms",
  },
  {
    href: "/admin/grade-scale",
    label: "Grading scale",
    icon: <GraduationCap className="h-4 w-4" />,
  },
  {
    href: "/admin/announcements",
    label: "Announcements",
    icon: <Megaphone className="h-4 w-4" />,
  },
  {
    href: "/help",
    label: "Staff Guide",
    icon: <CircleHelp className="h-4 w-4" />,
  },
];

const adminNav: NavItem[] = [
  {
    href: "/admin/pipeline",
    label: "Pipeline",
    icon: <Filter className="h-4 w-4" />,
  },
  {
    href: "/admin/payments",
    label: "Payments",
    icon: <Receipt className="h-4 w-4" />,
  },
  {
    href: "/admin/enrollments",
    label: "Enrollments",
    icon: <UsersRound className="h-4 w-4" />,
  },
  {
    href: "/admin/analytics",
    label: "Analytics",
    icon: <BarChart3 className="h-4 w-4" />,
  },
  {
    href: "/admin/pages",
    label: "Pages",
    icon: <FileArchive className="h-4 w-4" />,
  },
  {
    href: "/admin/sitemap",
    label: "Site map",
    icon: <Map className="h-4 w-4" />,
  },
];

function NavLink({
  item,
  count,
}: {
  item: NavItem;
  count?: number;
}): React.ReactElement {
  const pathname = usePathname();
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  return (
    <Link
      href={item.href}
      data-tour={item.tourId}
      aria-current={active ? "page" : undefined}
      className={cn(
        "focus-ring relative flex min-h-9 items-center gap-3 rounded-[12px] px-3 py-1.5 text-sm transition-colors ",
        active
          ? "bg-sidebar-active font-semibold text-primary-ink before:absolute before:-left-3 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-[3px] before:bg-sidebar-accent"
          : "font-medium text-sidebar-muted hover:bg-sidebar-2 hover:text-sidebar-foreground",
      )}
    >
      <span className={cn("shrink-0", active ? "opacity-100" : "opacity-80")}>
        {item.icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {count !== undefined && count > 0 && (
        <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-white">
          {count}
          <span className="sr-only"> pending</span>
        </span>
      )}
    </Link>
  );
}

function SectionLabel({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="mb-1 mt-4 px-3 text-[10.5px] font-bold uppercase tracking-[0.12em] text-sidebar-muted">
      {children}
    </div>
  );
}

function NavSections({
  isAdmin,
  isStaff,
  showTerms,
  pendingUsers,
}: {
  isAdmin: boolean;
  isStaff: boolean;
  showTerms: boolean;
  pendingUsers: number;
}): React.ReactElement {
  return (
    <>
      {mainNav.map((item) => (
        <NavLink key={item.href} item={item} />
      ))}
      <SectionLabel>Seminary</SectionLabel>
      {seminaryNav.map((item) => (
        <NavLink key={item.href} item={item} />
      ))}
      {isStaff && (
        <>
          <SectionLabel>Staff</SectionLabel>
          {staffNav
            .filter((item) => item.gate !== "terms" || showTerms)
            .map((item) => (
              <NavLink
                key={item.href}
                item={item}
                count={item.href === "/admin/users" ? pendingUsers : undefined}
              />
            ))}
        </>
      )}
      {isAdmin && (
        <>
          <SectionLabel>Admin</SectionLabel>
          {adminNav.map((item) => (
            <NavLink key={item.href} item={item} />
          ))}
        </>
      )}
    </>
  );
}

/**
 * Scrollable nav with a bottom fade shadow while more items sit below the fold,
 * so the lower groups (Admin) are discoverable on short screens.
 */
function ScrollNav({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}): React.ReactElement {
  const ref = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false);
  const update = useCallback(() => {
    const el = ref.current;
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);
  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [update]);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <nav ref={ref} onScroll={update} className={className}>
        {children}
      </nav>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-sidebar via-sidebar/80 to-transparent transition-opacity",
          more ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}

function AccountFooter({
  userName,
  roleLabel,
  signOutSlot,
}: {
  userName: string;
  roleLabel: string;
  signOutSlot: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex items-center gap-3 border-t border-border px-4 py-3.5">
      <span
        aria-hidden
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-[#3d0bb0] text-xs font-bold text-white"
      >
        {initialsOf(userName)}
      </span>
      <div className="min-w-0 flex-1">
        <Link
          href="/account"
          className="focus-ring block truncate rounded-sm text-sm font-semibold text-sidebar-foreground hover:underline "
          title="Account settings"
        >
          {userName}
        </Link>
        <div className="flex items-center gap-1 whitespace-nowrap text-xs text-sidebar-muted">
          <span className="min-w-0 truncate">{roleLabel}</span>
          <span aria-hidden className="shrink-0">·</span>
          <span className="shrink-0">{signOutSlot}</span>
        </div>
      </div>
    </div>
  );
}

function BrandLockup({
  compact = false,
}: {
  compact?: boolean;
}): React.ReactElement {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <BrandMark plate className={compact ? "h-9 w-9" : "h-10 w-10"} />
      <div className="min-w-0">
        <div className="font-display text-[17px] font-black leading-tight tracking-[-0.01em] text-sidebar-foreground">
          Example Seminary
        </div>
        {!compact && (
          <div className="mt-0.5 text-[10px] font-semibold uppercase leading-tight tracking-[0.12em] text-sidebar-muted">
            Example Church · Anytown
          </div>
        )}
      </div>
    </div>
  );
}

export function AppSidebar({
  isAdmin,
  isStaff,
  showTerms,
  userName,
  roleLabel,
  pendingUsers = 0,
  signOutSlot,
}: {
  isAdmin: boolean;
  isStaff: boolean;
  showTerms: boolean;
  userName: string;
  roleLabel: string;
  pendingUsers?: number;
  signOutSlot: React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const sections = (
    <NavSections
      isAdmin={isAdmin}
      isStaff={isStaff}
      showTerms={showTerms}
      pendingUsers={pendingUsers}
    />
  );

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-border bg-sidebar px-4 text-sidebar-foreground md:hidden print:hidden">
        <BrandLockup compact />
        <button
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="focus-ring flex h-11 w-11 items-center justify-center rounded-md hover:bg-sidebar-2 "
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 top-14 z-40 md:hidden print:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-[#1c1b22]/45"
            onClick={() => setOpen(false)}
          />
          <div
            className="absolute inset-y-0 left-0 flex w-[82%] max-w-80 flex-col bg-sidebar text-sidebar-foreground shadow-pop"
            onClick={(e) => {
              // Navigating (any link tap) closes the drawer.
              if ((e.target as HTMLElement).closest("a")) setOpen(false);
            }}
          >
            <ScrollNav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-3">
              {sections}
            </ScrollNav>
            <AccountFooter
              userName={userName}
              roleLabel={roleLabel}
              signOutSlot={signOutSlot}
            />
          </div>
        </div>
      )}
      <aside className="w-64 shrink-0 border-r border-border bg-sidebar text-sidebar-foreground max-md:hidden print:hidden">
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="flex h-[76px] shrink-0 items-center border-b border-border px-5">
            <BrandLockup />
          </div>
          <ScrollNav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 pb-6 pt-3">
            {sections}
          </ScrollNav>
          <AccountFooter
            userName={userName}
            roleLabel={roleLabel}
            signOutSlot={signOutSlot}
          />
        </div>
      </aside>
      {/* Phone tab bar: the four places a student goes most, one tap each. */}
      <nav
        aria-label="Quick"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden print:hidden"
      >
        {[
          { href: "/dashboard", label: "Home", icon: LayoutDashboard },
          { href: "/courses", label: "Courses", icon: BookOpen },
          { href: "/grades", label: "Grades", icon: GraduationCap },
        ].map((t) => {
          const active =
            pathname === t.href || pathname.startsWith(`${t.href}/`);
          const Icon = t.icon;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "focus-ring flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold",
                active ? "text-primary-ink" : "text-muted-foreground",
              )}
            >
              <Icon className="h-5 w-5" />
              {t.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="focus-ring flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-muted-foreground"
        >
          <Menu className="h-5 w-5" />
          More
        </button>
      </nav>
    </>
  );
}
