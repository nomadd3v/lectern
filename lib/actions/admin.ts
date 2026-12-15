// Server actions: admin.
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const statusSchema = z.object({
  userId: z.uuid(),
  status: z.enum(["approved", "rejected", "pending"]),
});

// Staff since 028 — instructors approve/reject/revoke STUDENTS only (RLS
// scopes their profiles UPDATE to student rows; the fail-fast guard mirrors
// it). Admins reach every row.
export async function setUserStatus(formData: FormData): Promise<void> {
  const viewer = await requireStaff();
  const { userId, status } = statusSchema.parse({
    userId: formData.get("userId"),
    status: formData.get("status"),
  });
  const supabase = await createClient();
  if (viewer.role !== "admin") {
    const { data: target } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .maybeSingle();
    if (target?.role !== "student") {
      throw new Error("Instructors can only manage student access");
    }
  }
  const { error } = await supabase
    .from("profiles")
    .update({ status })
    .eq("id", userId);
  if (error) throw new Error(`Failed to update status: ${error.message}`);
  revalidatePath("/admin/users");
}

const roleSchema = z.object({
  userId: z.uuid(),
  role: z.enum(["admin", "instructor", "student"]),
});

export async function setUserRole(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const { userId, role } = roleSchema.parse({
    userId: formData.get("userId"),
    role: formData.get("role"),
  });
  if (userId === admin.id && role !== "admin") {
    throw new Error("You cannot remove your own admin role");
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ role })
    .eq("id", userId);
  if (error) throw new Error(`Failed to update role: ${error.message}`);
  revalidatePath("/admin/users");
}

const archiveSchema = z.object({ userId: z.uuid() });

/**
 * Archive a user (admins only; ADR-002 soft delete). The RPC hides the profile from the
 * staff lists, sets status to "rejected" (so access is removed) and stamps archived_by. It
 * refuses self-archive. Enrolments, payments, grades and certificates are untouched.
 */
export async function archiveUser(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const { userId } = archiveSchema.parse({ userId: formData.get("userId") });
  if (userId === admin.id) throw new Error("You cannot archive yourself");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("archive_profile", { p_id: userId });
  if (error) throw new Error(`Failed to archive user: ${error.message}`);
  if (!data) throw new Error("That user could not be archived (already archived or not found)");
  revalidatePath("/admin/users");
  revalidatePath("/admin/pipeline");
  revalidatePath("/dashboard");
}

/** Restore an archived user. Clears the archive flag only: status stays as it was ("rejected"), staff re-approve deliberately. */
export async function restoreUser(formData: FormData): Promise<void> {
  await requireAdmin();
  const { userId } = archiveSchema.parse({ userId: formData.get("userId") });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("restore_profile", { p_id: userId });
  if (error) throw new Error(`Failed to restore user: ${error.message}`);
  if (!data) throw new Error("That user could not be restored (not archived or not found)");
  revalidatePath("/admin/users");
  revalidatePath("/admin/pipeline");
  revalidatePath("/dashboard");
}
