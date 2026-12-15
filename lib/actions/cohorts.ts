// Server actions: cohorts.
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

const cohortSchema = z.object({
  name: z.string().trim().min(2, "Name is required"),
  startsOn: z.string(),
  endsOn: z.string(),
  sortOrder: z.coerce.number().int(),
});

function fields(parsed: z.infer<typeof cohortSchema>): {
  starts_on: string | null;
  ends_on: string | null;
  sort_order: number;
} {
  return {
    starts_on: parsed.startsOn || null,
    ends_on: parsed.endsOn || null,
    sort_order: parsed.sortOrder,
  };
}

export async function createCohort(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  await requireStaff();
  const parsed = cohortSchema.safeParse({
    name: formData.get("name"),
    startsOn: formData.get("startsOn") ?? "",
    endsOn: formData.get("endsOn") ?? "",
    sortOrder: formData.get("sortOrder") ?? 0,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase
    .from("cohorts")
    .insert({ name: parsed.data.name, ...fields(parsed.data) });
  if (error) return { error: error.message };
  revalidatePath("/admin/cohorts");
  return null;
}

export async function updateCohort(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  await requireStaff();
  const cohortId = z.uuid().parse(formData.get("cohortId"));
  const parsed = cohortSchema.safeParse({
    name: formData.get("name"),
    startsOn: formData.get("startsOn") ?? "",
    endsOn: formData.get("endsOn") ?? "",
    sortOrder: formData.get("sortOrder") ?? 0,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase
    .from("cohorts")
    .update({ name: parsed.data.name, ...fields(parsed.data) })
    .eq("id", cohortId);
  if (error) return { error: error.message };
  revalidatePath("/admin/cohorts");
  return null;
}

/** Soft delete via RPC (admin-only inside the RPC); hard delete is console-only. */
export async function deleteCohort(formData: FormData): Promise<void> {
  const cohortId = z.uuid().parse(formData.get("cohortId"));
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "cohort",
    p_id: cohortId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidatePath("/admin/cohorts");
}
