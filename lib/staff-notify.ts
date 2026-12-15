import "server-only";
import type { createServiceClient } from "@/lib/supabase/service";

/**
 * Who gets the staff notices for new leads, info requests and submitted applications.
 *
 * Default: the tenant's approved admins and instructors. STAFF_NOTIFY_TO (comma-separated
 * addresses) replaces that list for the DEFAULT tenant only, so the people who follow up
 * leads need not hold a staff role, and an instructor need not be mailed. Other tenants
 * always use their own staff, so one tenant's leads never reach another's inbox.
 */
export async function staffNotifyEmails(
  svc: ReturnType<typeof createServiceClient>,
  tenant: { id: string; slug: string }
): Promise<string[]> {
  const defaultSlug = process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ?? "main";
  if (tenant.slug === defaultSlug) {
    const override = (process.env.STAFF_NOTIFY_TO ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (override.length > 0) return override;
  }
  const { data: staff } = await svc
    .from("profiles")
    .select("email")
    .eq("tenant_id", tenant.id)
    .in("role", ["admin", "instructor"])
    .eq("status", "approved");
  return (staff ?? []).map((a) => a.email).filter((e): e is string => Boolean(e));
}
