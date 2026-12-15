"use server";

// In-app announcements (ADR-010): seminary-wide (courseId absent, staff-only)
// or per-course (that course's instructor). No edit — an announcement is a
// posted record; correct by soft-delete + repost (delivery stays honest).

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { enhanceAnnouncement } from "@/lib/ai/enhance-announcement";
import { getProfile, requireCourseInstructor, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

const postSchema = z.object({
  courseId: z.uuid().optional(),
  title: z.string().trim().min(1, "Title is required").max(200),
  bodyMd: z.string().trim().max(20_000),
});

export async function postAnnouncement(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const rawCourseId = formData.get("courseId");
  const parsed = postSchema.safeParse({
    courseId: rawCourseId ? String(rawCourseId) : undefined,
    title: formData.get("title"),
    bodyMd: formData.get("bodyMd") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  if (parsed.data.courseId) {
    await requireCourseInstructor(parsed.data.courseId);
  } else {
    await requireStaff();
  }
  const profile = await getProfile();
  if (!profile) return { error: "Not signed in" };

  // Cosmetic and best-effort: null means the body is short, AI is unavailable,
  // or the proposed formatting changed the author's wording.
  const bodyMd =
    (await enhanceAnnouncement(parsed.data.bodyMd)) ?? parsed.data.bodyMd;

  const supabase = await createClient();
  const { error } = await supabase.from("announcements").insert({
    course_id: parsed.data.courseId ?? null,
    author_id: profile.id,
    title: parsed.data.title,
    body_md: bodyMd,
  });
  if (error) return { error: error.message };

  revalidatePath("/dashboard");
  if (parsed.data.courseId) {
    revalidatePath(`/courses/${parsed.data.courseId}`);
    revalidatePath(`/courses/${parsed.data.courseId}/manage/announcements`);
  } else {
    revalidatePath("/admin/announcements");
  }
  return null;
}

/** Soft delete via the RPC (author, course instructor, or admin). */
export async function deleteAnnouncement(formData: FormData): Promise<void> {
  const announcementId = z.uuid().parse(formData.get("announcementId"));
  const courseId = formData.get("courseId");
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "announcement",
    p_id: announcementId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidatePath("/dashboard");
  if (courseId) {
    revalidatePath(`/courses/${courseId}`);
    revalidatePath(`/courses/${courseId}/manage/announcements`);
  } else {
    revalidatePath("/admin/announcements");
  }
}
