"use server";

// Seminary-level surfaces (ADR-010): the About page + seminary-wide resource
// library. Same mutation contract as every other domain file — gate, zod,
// supabase, FormState — and the ADR-002 posture (soft delete via RPC only).

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

const aboutSchema = z.object({
  contentMd: z.string().max(50_000),
});

/** Admin-only edit of the seminary About page (seminary_pages slug 'about'). */
export async function updateAboutPage(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = aboutSchema.safeParse({
    contentMd: formData.get("contentMd") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase
    .from("seminary_pages")
    .update({ content_md: parsed.data.contentMd })
    .eq("slug", "about");
  if (error) return { error: error.message };
  revalidatePath("/about");
  return null;
}

const linkSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  author: z.string().trim().max(200),
  url: z.url("Enter a valid URL (https://…)"),
});

export async function addSeminaryResourceLink(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = linkSchema.safeParse({
    title: formData.get("title"),
    author: formData.get("author") ?? "",
    url: formData.get("url"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("seminary_resources").insert({
    kind: "link",
    title: parsed.data.title,
    author: parsed.data.author || null,
    url: parsed.data.url,
  });
  if (error) return { error: error.message };
  revalidatePath("/about");
  return null;
}

const fileMetaSchema = z.object({
  title: z.string().trim().min(1),
  author: z.string().trim().max(200),
  storagePath: z.string().min(1),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
});

/** Records metadata AFTER the browser uploaded directly to Storage. */
export async function addSeminaryResourceFile(input: {
  title: string;
  author: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<{ error?: string }> {
  const parsed = fileMetaSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireStaff();
  if (!parsed.data.storagePath.startsWith("seminary/")) {
    return { error: "Storage path is not in the seminary library" };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("seminary_resources").insert({
    kind: "file",
    title: parsed.data.title,
    author: parsed.data.author || null,
    storage_path: parsed.data.storagePath,
    mime_type: parsed.data.mimeType,
    size_bytes: parsed.data.sizeBytes,
  });
  if (error) return { error: error.message };
  revalidatePath("/about");
  return {};
}

const updateSchema = z.object({
  resourceId: z.uuid(),
  title: z.string().trim().min(1, "Title is required"),
  author: z.string().trim().max(200),
  url: z.url("Enter a valid URL (https://…)").or(z.literal("")),
});

export async function updateSeminaryResource(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = updateSchema.safeParse({
    resourceId: formData.get("resourceId"),
    title: formData.get("title"),
    author: formData.get("author") ?? "",
    url: formData.get("url") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireStaff();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seminary_resources")
    .update({
      title: parsed.data.title,
      author: parsed.data.author || null,
      ...(parsed.data.url ? { url: parsed.data.url } : {}),
    })
    .eq("id", parsed.data.resourceId)
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Resource not found" };
  revalidatePath("/about");
  return null;
}

/** Soft delete; the storage object is intentionally kept (ADR-002). */
export async function deleteSeminaryResource(formData: FormData): Promise<void> {
  const resourceId = z.uuid().parse(formData.get("resourceId"));
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "seminary_resource",
    p_id: resourceId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidatePath("/about");
}
