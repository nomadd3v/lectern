// Library module: auth.
import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant";
import type { Database } from "@/lib/supabase/types";

export const VIEW_AS_STUDENT_COOKIE = "lectern-view-student";

export type Profile = Database["lectern"]["Tables"]["profiles"]["Row"];
export type Course = Database["lectern"]["Tables"]["courses"]["Row"];

/**
 * The signed-in user's lectern profile, or null if signed out / no profile
 * yet (pre-existing shared-project account that hasn't requested access).
 * Cached per request.
 */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  return data ?? null;
});

/** Gate for all (app) pages: signed in AND approved, else redirect. */
export async function requireApproved(): Promise<Profile> {
  const profile = await getProfile();
  if (!profile) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    redirect(user ? "/pending" : "/login");
  }
  await assertHostTenant(profile);
  // Archived profiles are also set to status "rejected" by archive_profile (050); the
  // archived_at check keeps them out even if one is re-approved while still archived.
  if (profile.status !== "approved" || profile.archived_at) redirect("/pending");
  return profile;
}

/**
 * A profile belongs to exactly one tenant (profile.tenant_id; RLS keys on it). If the
 * request host names a different tenant, the user is signed in to the wrong site: send
 * them to /wrong-tenant instead of rendering another tenant's data under this host's
 * branding. RLS already prevents cross-tenant reads; this is the UX/boundary check.
 * With TENANT_STRICT=1 an unresolvable host also fails closed.
 */
export async function assertHostTenant(profile: Profile): Promise<void> {
  const tenant = await getTenant();
  if (!tenant) {
    if (process.env.TENANT_STRICT === "1") redirect("/wrong-tenant");
    return;
  }
  if (profile.tenant_id !== tenant.id) redirect("/wrong-tenant");
}

export async function requireStaff(): Promise<Profile> {
  const profile = await requireApproved();
  if (profile.role !== "admin" && profile.role !== "instructor") notFound();
  return profile;
}

export async function requireAdmin(): Promise<Profile> {
  const profile = await requireApproved();
  if (profile.role !== "admin") notFound();
  return profile;
}

/**
 * Gate for course-management surfaces: the course's instructor or an admin.
 * Returns both profile and course (fetched under RLS).
 */
export async function requireCourseInstructor(
  courseId: string
): Promise<{ profile: Profile; course: Course }> {
  const profile = await requireApproved();
  const supabase = await createClient();
  const { data: course } = await supabase
    .from("courses")
    .select("*")
    .eq("id", courseId)
    .maybeSingle();
  if (!course) notFound();
  const isInstructor =
    profile.role === "admin" ||
    (profile.role === "instructor" && course.instructor_id === profile.id);
  if (!isInstructor) notFound();
  return { profile, course };
}

export function isStaff(profile: Profile): boolean {
  return profile.role === "admin" || profile.role === "instructor";
}

/**
 * UX-only "view as student" mode (ADR-004). The cookie can only SUBTRACT
 * staff rendering — effective staff is isStaff(profile) && !viewingAsStudent()
 * — so it is never a security boundary; RLS ignores it entirely.
 */
export async function viewingAsStudent(): Promise<boolean> {
  const store = await cookies();
  return store.get(VIEW_AS_STUDENT_COOKIE)?.value === "1";
}
