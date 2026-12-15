import { requireStaff } from "@/lib/auth";

// Staff at the boundary (instructors reach /admin/applications and
// /admin/announcements); every page under here runs its own real gate —
// requireAdmin stays on the admin-only pages.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactElement> {
  await requireStaff();
  return <>{children}</>;
}
