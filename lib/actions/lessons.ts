// Server actions: lessons.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireApproved, requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadLessonLocks } from "@/lib/pacing-server";
import type { FormState } from "@/lib/actions/auth";
import { etLocalToIso } from "@/lib/sessions";
import { isVideoUid } from "@/lib/video/urls";

const lessonSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Title is required"),
  sectionTitle: z.string().trim().max(200),
  contentMd: z.string(),
});

export async function createLesson(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = lessonSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    sectionTitle: formData.get("sectionTitle") ?? "",
    contentMd: formData.get("contentMd") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { data: last } = await supabase
    .from("lessons")
    .select("sort_order")
    .eq("course_id", parsed.data.courseId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("lessons")
    .insert({
      course_id: parsed.data.courseId,
      title: parsed.data.title,
      section_title: parsed.data.sectionTitle || null,
      content_md: parsed.data.contentMd,
      sort_order: (last?.sort_order ?? 0) + 1,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };
  redirect(`/courses/${parsed.data.courseId}/manage/lessons/${data.id}`);
}

/**
 * Instant-create for the P2.7 composer: inserts a hidden ("Untitled lesson",
 * published_at null) row and redirects straight into the composer — no
 * intermediate "new lesson" form. Mirrors createLesson's server-assigned
 * sort_order (append to the end).
 */
export async function createDraftLesson(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  await requireCourseInstructor(courseId);

  const supabase = await createClient();
  const { data: last } = await supabase
    .from("lessons")
    .select("sort_order")
    .eq("course_id", courseId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("lessons")
    .insert({
      course_id: courseId,
      title: "Untitled lesson",
      content_md: "",
      published_at: null,
      sort_order: (last?.sort_order ?? 0) + 1,
    })
    .select("id")
    .single();
  if (error) throw new Error(`Create failed: ${error.message}`);
  redirect(`/courses/${courseId}/manage/lessons/${data.id}`);
}

const autosaveSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  title: z.string().trim().min(1, "Title is required").optional(),
  // sectionTitle isn't in the P2.7 spec's literal signature, but section
  // headers are still a real, user-visible field (lesson-outline.tsx, the
  // student syllabus groups on it) — createDraftLesson leaves it null and
  // there is no other editor for it, so the composer routes it through the
  // same debounced autosave rather than dropping the capability.
  sectionTitle: z.string().trim().max(200).optional(),
  contentMd: z.string().optional(),
});

/**
 * Controlled-mode autosave for the composer. Deliberately never touches
 * published_at (draft/visible is the separate setLessonVisibility action) and
 * never revalidatePath's — every keystroke would otherwise thrash the page;
 * the client shows its own "Saved/Saving…" indicator instead.
 */
export async function autosaveLesson(input: {
  courseId: string;
  lessonId: string;
  title?: string;
  sectionTitle?: string;
  contentMd?: string;
}): Promise<{ savedAt?: string; error?: string }> {
  const parsed = autosaveSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const updates: { title?: string; section_title?: string | null; content_md?: string } = {};
  if (parsed.data.title !== undefined) updates.title = parsed.data.title;
  if (parsed.data.sectionTitle !== undefined) {
    updates.section_title = parsed.data.sectionTitle || null;
  }
  if (parsed.data.contentMd !== undefined) updates.content_md = parsed.data.contentMd;
  if (Object.keys(updates).length === 0) return { savedAt: new Date().toISOString() };

  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update(updates)
    .eq("id", parsed.data.lessonId)
    .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  return { savedAt: new Date().toISOString() };
}

const visibilitySchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  visible: z.enum(["true", "false"]),
});

/** Per-lesson draft/published toggle (migration 011). Staff SELECT is
 *  unconditional on published_at, so this plain UPDATE never trips the
 *  can't-update-into-invisible RLS trap (see 004/soft_delete for the pattern
 *  that DOES need an RPC). */
export async function setLessonVisibility(formData: FormData): Promise<void> {
  const parsed = visibilitySchema.parse({
    courseId: formData.get("courseId"),
    lessonId: formData.get("lessonId"),
    visible: formData.get("visible"),
  });
  await requireCourseInstructor(parsed.courseId);
  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({ published_at: parsed.visible === "true" ? new Date().toISOString() : null })
    .eq("id", parsed.lessonId)
    .eq("course_id", parsed.courseId);
  if (error) throw new Error(`Visibility update failed: ${error.message}`);
  revalidatePath(`/courses/${parsed.courseId}/manage/lessons/${parsed.lessonId}`);
  revalidatePath(`/courses/${parsed.courseId}/manage/lessons`);
  revalidatePath(`/courses/${parsed.courseId}`);
}

export async function updateLesson(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const lessonId = z.uuid().parse(formData.get("lessonId"));
  const parsed = lessonSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    sectionTitle: formData.get("sectionTitle") ?? "",
    contentMd: formData.get("contentMd") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({
      title: parsed.data.title,
      section_title: parsed.data.sectionTitle || null,
      content_md: parsed.data.contentMd,
    })
    .eq("id", lessonId)
    .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}`);
  return null;
}

const optionalHttpsUrl = (label: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || (/^https:\/\/\S+$/i.test(v) && URL.canParse(v)), {
      message: `${label} must be a full https:// link.`,
    });

const sessionSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  // datetime-local wall time in America/New_York, or "" to clear.
  liveAt: z
    .string()
    .trim()
    .refine((v) => v === "" || etLocalToIso(v) !== null, "Enter a valid class date and time."),
  liveUrl: optionalHttpsUrl("Live class link"),
  recordingUrl: optionalHttpsUrl("Recording link"),
  streamVideoId: z
    .string()
    .trim()
    .refine((v) => v === "" || isVideoUid(v), "Stream video ID must be 16-64 letters and numbers."),
});

/** Class date/time (ET), live link and recording link for a lesson (migration 037). */
export async function updateLessonSession(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = sessionSchema.safeParse({
    courseId: formData.get("courseId"),
    lessonId: formData.get("lessonId"),
    liveAt: formData.get("liveAt") ?? "",
    liveUrl: formData.get("liveUrl") ?? "",
    recordingUrl: formData.get("recordingUrl") ?? "",
    streamVideoId: formData.get("streamVideoId") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({
      live_at: parsed.data.liveAt ? etLocalToIso(parsed.data.liveAt) : null,
      live_url: parsed.data.liveUrl || null,
      recording_url: parsed.data.recordingUrl || null,
      stream_video_uid: parsed.data.streamVideoId || null,
    })
    .eq("id", parsed.data.lessonId)
    .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}`);
  revalidatePath(`/courses/${parsed.data.courseId}/lessons/${parsed.data.lessonId}`);
  revalidatePath("/dashboard");
  return null;
}

const moveSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  direction: z.enum(["up", "down"]),
});

/** Swap sort_order with the neighboring lesson. */
export async function moveLesson(formData: FormData): Promise<void> {
  const { courseId, lessonId, direction } = moveSchema.parse({
    courseId: formData.get("courseId"),
    lessonId: formData.get("lessonId"),
    direction: formData.get("direction"),
  });
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { data: lessons } = await supabase
    .from("lessons")
    .select("id, sort_order")
    .eq("course_id", courseId)
    .order("sort_order");
  if (!lessons) return;
  const idx = lessons.findIndex((l) => l.id === lessonId);
  const swapWith = direction === "up" ? idx - 1 : idx + 1;
  if (idx < 0 || swapWith < 0 || swapWith >= lessons.length) return;
  const a = lessons[idx];
  const b = lessons[swapWith];
  await supabase
    .from("lessons")
    .update({ sort_order: b.sort_order })
    .eq("id", a.id);
  await supabase
    .from("lessons")
    .update({ sort_order: a.sort_order })
    .eq("id", b.id);
  revalidatePath(`/courses/${courseId}/manage/lessons`);
}

const reorderSchema = z.object({
  courseId: z.uuid(),
  orderedIds: z.array(z.uuid()).min(1),
});

/**
 * Batch reorder for the drag-and-drop outline (components/lesson-outline.tsx).
 * Validates the submitted id set is EXACTLY the course's current
 * non-deleted lesson ids — same size, same members, no foreign/stale ids
 * smuggled in — before writing sequential sort_order values. moveLesson
 * (single neighbor swap) is unchanged and stays the keyboard-fallback path.
 */
export async function reorderLessons(input: {
  courseId: string;
  orderedIds: string[];
}): Promise<{ error?: string }> {
  const parsed = reorderSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { data: current } = await supabase
    .from("lessons")
    .select("id")
    .eq("course_id", parsed.data.courseId);
  const currentIds = new Set((current ?? []).map((l) => l.id));
  const submittedIds = new Set(parsed.data.orderedIds);
  const setsMatch =
    currentIds.size === submittedIds.size &&
    [...currentIds].every((id) => submittedIds.has(id));
  if (!setsMatch) {
    return { error: "The lesson list changed — reload and try again" };
  }

  for (let i = 0; i < parsed.data.orderedIds.length; i++) {
    const { error } = await supabase
      .from("lessons")
      .update({ sort_order: i + 1 })
      .eq("id", parsed.data.orderedIds[i])
      .eq("course_id", parsed.data.courseId);
    if (error) return { error: error.message };
  }
  revalidatePath(`/courses/${parsed.data.courseId}/manage/lessons`);
  revalidatePath(`/courses/${parsed.data.courseId}/manage`);
  return {};
}

/** Soft delete via the soft_delete RPC; hard deletion is console-only (ADR-002). */
export async function deleteLesson(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const lessonId = z.uuid().parse(formData.get("lessonId"));
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "lesson",
    p_id: lessonId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  redirect(`/courses/${courseId}/manage/lessons`);
}

const linkSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  title: z.string().trim().min(1, "Link title is required"),
  url: z.url("Enter a valid URL (https://…)"),
});

export async function addLinkAttachment(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = linkSchema.safeParse({
    courseId: formData.get("courseId"),
    lessonId: formData.get("lessonId"),
    title: formData.get("title"),
    url: formData.get("url"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  const supabase = await createClient();
  const { error } = await supabase.from("lesson_attachments").insert({
    lesson_id: parsed.data.lessonId,
    kind: "link",
    title: parsed.data.title,
    url: parsed.data.url,
  });
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/manage/lessons/${parsed.data.lessonId}`);
  return null;
}

const fileMetaSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  title: z.string().trim().min(1),
  storagePath: z.string().min(1),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
});

/** Records metadata AFTER the browser uploaded directly to Storage. */
export async function addFileAttachment(input: {
  courseId: string;
  lessonId: string;
  title: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<{ error?: string }> {
  const parsed = fileMetaSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);
  if (!parsed.data.storagePath.startsWith(`materials/${parsed.data.courseId}/`)) {
    return { error: "Storage path does not match course" };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("lesson_attachments").insert({
    lesson_id: parsed.data.lessonId,
    kind: "file",
    title: parsed.data.title,
    storage_path: parsed.data.storagePath,
    mime_type: parsed.data.mimeType,
    size_bytes: parsed.data.sizeBytes,
  });
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/manage/lessons/${parsed.data.lessonId}`);
  return {};
}

/** Soft delete; the storage object is intentionally kept (ADR-002). */
export async function deleteAttachment(formData: FormData): Promise<void> {
  const courseId = z.uuid().parse(formData.get("courseId"));
  const attachmentId = z.uuid().parse(formData.get("attachmentId"));
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "lesson_attachment",
    p_id: attachmentId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidatePath(`/courses/${courseId}`);
}

const completeSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  completed: z.enum(["true", "false"]),
});

export async function toggleLessonComplete(formData: FormData): Promise<void> {
  const { courseId, lessonId, completed } = completeSchema.parse({
    courseId: formData.get("courseId"),
    lessonId: formData.get("lessonId"),
    completed: formData.get("completed"),
  });
  const profile = await requireApproved();
  const supabase = await createClient();
  if (completed === "true") {
    // Pacing (ADR-021): a paced student cannot complete a lesson that has not unlocked.
    // The lesson's real course is looked up, never trusted from the form.
    const { data: row } = await supabase
      .from("lessons")
      .select("course_id")
      .eq("id", lessonId)
      .maybeSingle();
    const { lockedLessonIds } = await loadLessonLocks(
      supabase,
      profile.id,
      row ? [row.course_id] : []
    );
    if (lockedLessonIds.has(lessonId)) {
      throw new Error("This lesson has not unlocked yet");
    }
    const { error } = await supabase
      .from("lesson_completions")
      .upsert(
        { lesson_id: lessonId, student_id: profile.id },
        { onConflict: "lesson_id,student_id" }
      );
    if (error) throw new Error(`Completion update failed: ${error.message}`);
  } else {
    const { error } = await supabase
      .from("lesson_completions")
      .delete()
      .eq("lesson_id", lessonId)
      .eq("student_id", profile.id);
    if (error) throw new Error(`Completion update failed: ${error.message}`);
  }
  revalidatePath(`/courses/${courseId}`);
}
