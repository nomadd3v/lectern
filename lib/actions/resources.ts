// Server actions: resources.
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

const linkSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Title is required"),
  author: z.string().trim().max(200),
  url: z.url("Enter a valid URL (https://…)"),
});

export async function addResourceLink(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = linkSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    author: formData.get("author") ?? "",
    url: formData.get("url"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  const supabase = await createClient();
  const { error } = await supabase.from("course_resources").insert({
    course_id: parsed.data.courseId,
    kind: "link",
    title: parsed.data.title,
    author: parsed.data.author || null,
    url: parsed.data.url,
  });
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/resources`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage/resources`);
  return null;
}

const fileMetaSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1),
  author: z.string().trim().max(200),
  storagePath: z.string().min(1),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
});

/** Records metadata AFTER the browser uploaded directly to Storage. */
export async function addResourceFile(input: {
  courseId: string;
  title: string;
  author: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<{ error?: string }> {
  const parsed = fileMetaSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  if (!parsed.data.storagePath.startsWith(`resources/${parsed.data.courseId}/`)) {
    return { error: "Storage path does not match course" };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("course_resources").insert({
    course_id: parsed.data.courseId,
    kind: "file",
    title: parsed.data.title,
    author: parsed.data.author || null,
    storage_path: parsed.data.storagePath,
    mime_type: parsed.data.mimeType,
    size_bytes: parsed.data.sizeBytes,
  });
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/resources`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage/resources`);
  return {};
}

const updateResourceSchema = z.object({
  courseId: z.uuid(),
  resourceId: z.uuid(),
  title: z.string().trim().min(1, "Title is required"),
  author: z.string().trim().max(200),
  url: z.url("Enter a valid URL (https://…)").or(z.literal("")),
  requirement: z.enum(["required", "suggested"]),
});

/** Edits resource metadata; file resources keep their uploaded object. */
export async function updateResource(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = updateResourceSchema.safeParse({
    courseId: formData.get("courseId"),
    resourceId: formData.get("resourceId"),
    title: formData.get("title"),
    author: formData.get("author") ?? "",
    url: formData.get("url") ?? "",
    requirement: formData.get("requirement") ?? "suggested",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("course_resources")
    .update({
      title: parsed.data.title,
      author: parsed.data.author || null,
      requirement: parsed.data.requirement,
      // url applies to link resources only; the edit form omits it for files.
      ...(parsed.data.url ? { url: parsed.data.url } : {}),
    })
    .eq("id", parsed.data.resourceId)
    .eq("course_id", parsed.data.courseId)
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Resource not found" };
  revalidatePath(`/courses/${parsed.data.courseId}/resources`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage/resources`);
  return null;
}

/** Soft delete; the storage object is intentionally kept (ADR-002). */
export async function deleteResource(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const resourceId = z.uuid().parse(formData.get("resourceId"));
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "course_resource",
    p_id: resourceId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidatePath(`/courses/${courseId}/resources`);
  revalidatePath(`/courses/${courseId}/manage/resources`);
}
