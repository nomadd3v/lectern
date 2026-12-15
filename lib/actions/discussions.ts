// Server actions: discussions.
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireApproved, requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";
import type { Json } from "@/lib/supabase/types";
import { sanitizeRichText } from "@/lib/rich-text";

const threadSchema = z.object({
  courseId: z.uuid(),
  title: z.string().trim().min(1, "Title is required"),
  bodyJson: z.string(),
});

export async function createThread(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = threadSchema.safeParse({
    courseId: formData.get("courseId"),
    title: formData.get("title"),
    bodyJson: formData.get("bodyJson"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const profile = await requireApproved();
  // The client's JSON is rebuilt against the allow-list and the plain text is derived from it.
  const body = sanitizeRichText(parsed.data.bodyJson);
  if (!body.ok) return { error: body.error };
  if (!body.text) return { error: "Write something to start the discussion" };

  const supabase = await createClient();
  // RLS: insert requires can_access_course + author = self.
  const { data, error } = await supabase
    .from("discussion_threads")
    .insert({
      course_id: parsed.data.courseId,
      author_id: profile.id,
      title: parsed.data.title,
      body_md: body.text,
      body_json: body.doc as unknown as Json,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };
  redirect(`/courses/${parsed.data.courseId}/discussions/${data.id}`);
}

const replySchema = z.object({
  courseId: z.uuid(),
  threadId: z.uuid(),
  parentReplyId: z.uuid().nullable(),
  bodyJson: z.string(),
});

export async function createReply(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const rawParent = formData.get("parentReplyId");
  const parsed = replySchema.safeParse({
    courseId: formData.get("courseId"),
    threadId: formData.get("threadId"),
    parentReplyId: rawParent ? String(rawParent) : null,
    bodyJson: formData.get("bodyJson"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const profile = await requireApproved();
  const body = sanitizeRichText(parsed.data.bodyJson);
  if (!body.ok) return { error: body.error };
  if (!body.text) return { error: "Reply can't be empty" };

  const supabase = await createClient();
  const { error } = await supabase.from("discussion_replies").insert({
    thread_id: parsed.data.threadId,
    author_id: profile.id,
    parent_reply_id: parsed.data.parentReplyId,
    body_md: body.text,
    body_json: body.doc as unknown as Json,
  });
  if (error) return { error: error.message };
  revalidatePath(
    `/courses/${parsed.data.courseId}/discussions/${parsed.data.threadId}`
  );
  return null;
}

const deleteReplySchema = z.object({
  courseId: z.uuid(),
  threadId: z.uuid(),
  replyId: z.uuid(),
});

export async function deleteReply(formData: FormData): Promise<void> {
  const parsed = deleteReplySchema.parse({
    courseId: formData.get("courseId"),
    threadId: formData.get("threadId"),
    replyId: formData.get("replyId"),
  });
  await requireApproved();
  const supabase = await createClient();
  // Soft delete via RPC (author or course staff only); hard deletion is
  // console-only (ADR-002).
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "discussion_reply",
    p_id: parsed.replyId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidatePath(`/courses/${parsed.courseId}/discussions/${parsed.threadId}`);
}

const threadModSchema = z.object({
  courseId: z.uuid(),
  threadId: z.uuid(),
});

export async function deleteThread(formData: FormData): Promise<void> {
  const parsed = threadModSchema.parse({
    courseId: formData.get("courseId"),
    threadId: formData.get("threadId"),
  });
  await requireApproved();
  const supabase = await createClient();
  // Soft delete via RPC (author or course staff only); hard deletion is
  // console-only (ADR-002).
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "discussion_thread",
    p_id: parsed.threadId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  redirect(`/courses/${parsed.courseId}/discussions`);
}

export async function togglePinThread(formData: FormData): Promise<void> {
  const parsed = threadModSchema.parse({
    courseId: formData.get("courseId"),
    threadId: formData.get("threadId"),
  });
  const pinned = formData.get("pinned") === "true";
  // Pinning is staff-only (rule 16); the protect_thread_pinned trigger
  // enforces the same at the database layer.
  await requireCourseInstructor(parsed.courseId);
  const supabase = await createClient();
  const { error } = await supabase
    .from("discussion_threads")
    .update({ pinned })
    .eq("id", parsed.threadId);
  if (error) throw new Error(`Pin failed: ${error.message}`);
  revalidatePath(`/courses/${parsed.courseId}/discussions`);
}
