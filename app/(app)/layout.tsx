// Layout for `/`.
import { AppSidebar } from "@/components/app-sidebar";
import { StudentViewBanner } from "@/components/student-view-banner";
import { HelpFab } from "@/components/help-fab";
import { signOut } from "@/lib/actions/auth";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// THE gate for the authenticated app: signed in + approved, or redirected by
// requireApproved(). Role checks for admin/manage surfaces live in their own
// layouts; server actions re-verify; RLS is the real enforcement.
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const studentView = isStaff(profile) && (await viewingAsStudent());
  // The Terms page only earns a nav slot once a second term exists; until then
  // it's a form field nobody needs. Still reachable at /admin/cohorts.
  let showTerms = false;
  let pendingUsers = 0;
  if (isStaff(profile)) {
    const supabase = await createClient();
    const [{ count }, pending] = await Promise.all([
      supabase
        .from("cohorts")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null),
      // Same count the admin dashboard shows — drives the Users nav chip.
      profile.role === "admin"
        ? supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending")
        : Promise.resolve({ count: 0 }),
    ]);
    showTerms = (count ?? 0) > 1;
    pendingUsers = pending.count ?? 0;
  }
  const roleLabel =
    profile.role === "admin"
      ? "Administrator"
      : profile.role === "instructor"
        ? "Instructor"
        : "Student";

  return (
    <div className="flex min-h-screen max-md:flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:outline-2 focus:outline-offset-2 focus:outline-primary"
      >
        Skip to content
      </a>
      <AppSidebar
        isAdmin={profile.role === "admin"}
        isStaff={isStaff(profile)}
        showTerms={showTerms}
        userName={profile.full_name}
        roleLabel={roleLabel}
        pendingUsers={pendingUsers}
        signOutSlot={
          <form action={signOut} className="inline">
            <button
              type="submit"
              className="focus-ring rounded-sm text-xs text-sidebar-muted hover:text-sidebar-foreground hover:underline"
            >
              Sign out
            </button>
          </form>
        }
      />
      <div className="min-w-0 flex-1 bg-canvas">
        <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 pb-24 pt-5 outline-none sm:px-8 sm:pt-9 md:pb-12">
          {studentView && <StudentViewBanner />}
          {children}
        </main>
      </div>
      {/* Help & feedback FAB (ADR-013b) — all staff; the tour scopes its steps
          per role, and submitFeedback re-verifies via requireStaff. */}
      {(profile.role === "admin" || profile.role === "instructor") && (
        <HelpFab
          firstName={profile.full_name?.split(" ")[0]}
          role={profile.role}
        />
      )}
    </div>
  );
}
