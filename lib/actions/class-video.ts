"use server";

// "Draft study notes from class video" (ADR-007 addendum 2026-12-14).
// ---------------------------------------------------------------------------
// Repo mutation contract: "use server" → requireCourseInstructor gate → zod
// safeParse → work → return state. Two actions:
//  - classVideoTranscript: Cloudflare Stream captions → plain text (starts
//    caption generation when there are none; the client polls).
//  - saveStudyNotes: writes the reviewed notes to the lesson's content_md,
//    server-side (re-gated), Replace or Append. Never `.delete()` (ADR-002).
// The transcript → notes step is the existing condense pass
// (condenseLessonChunk in lib/actions/ingest.ts), driven by the client.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCourseInstructor } from "@/lib/auth";
import { AI_MAX_INPUT_CHARS, TEXT_CAP } from "@/lib/ai/limits";
import { vttToText } from "@/lib/ingest/vtt-to-text";
import { createClient } from "@/lib/supabase/server";
import {
  CaptionsError,
  fetchCaptionsVtt,
  generateCaptions,
  isCaptionsConfigured,
  listCaptions,
} from "@/lib/video/captions";
import { isVideoUid } from "@/lib/video/urls";

const transcriptSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  /** True only for the instructor's button click (not for polls): a failed
   *  caption job is restarted once per click instead of on every poll. */
  retryFailed: z.boolean().optional(),
});

export type ClassVideoTranscript =
  | { status: "unconfigured" }
  | { status: "generating" }
  | { status: "ready"; text: string; truncated: boolean }
  | { status: "error"; error: string };

export async function classVideoTranscript(input: {
  courseId: string;
  lessonId: string;
  retryFailed?: boolean;
}): Promise<ClassVideoTranscript> {
  const parsed = transcriptSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { data: lesson } = await supabase
    .from("lessons")
    .select("stream_video_uid")
    .eq("id", parsed.data.lessonId)
    .eq("course_id", parsed.data.courseId)
    .maybeSingle();
  if (!lesson) return { status: "error", error: "Lesson not found." };

  if (!isCaptionsConfigured()) return { status: "unconfigured" };
  const uid = lesson.stream_video_uid;
  if (!isVideoUid(uid)) {
    return { status: "error", error: "This lesson has no class video attached." };
  }

  try {
    const tracks = await listCaptions(uid);
    const en = tracks.find((t) => t.language.toLowerCase().startsWith("en"));
    if (!en) {
      await generateCaptions(uid);
      return { status: "generating" };
    }
    if (en.status === "inprogress") return { status: "generating" };
    if (en.status === "error") {
      if (parsed.data.retryFailed) {
        await generateCaptions(uid);
        return { status: "generating" };
      }
      return {
        status: "error",
        error: "Cloudflare couldn't generate captions for this video. Try again, or check the video in Cloudflare Stream.",
      };
    }
    const text = vttToText(await fetchCaptionsVtt(uid, en.language));
    if (!text) return { status: "error", error: "The captions came back empty." };
    return {
      status: "ready",
      // Same ceiling runCondense enforces: a longer class condenses its first
      // AI_MAX_INPUT_CHARS and the card shows the truncation warning.
      text: text.slice(0, AI_MAX_INPUT_CHARS),
      truncated: text.length > AI_MAX_INPUT_CHARS,
    };
  } catch (e) {
    return {
      status: "error",
      error: e instanceof CaptionsError ? e.message : "Couldn't read the class video captions.",
    };
  }
}

const saveSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  notesMd: z.string().trim().min(1, "There are no notes to save.").max(TEXT_CAP),
  mode: z.enum(["replace", "append"]),
  /** Required (true) when the lesson already has content. */
  confirmExisting: z.boolean().optional(),
});

/**
 * Save reviewed study notes into the lesson. The lesson may already be
 * published to students, so: existing content is never touched unless the
 * caller explicitly confirmed (Replace overwrites; Append adds a "Study notes"
 * section below it). Reads the CURRENT content_md server-side, so an append
 * can't clobber edits made since the page loaded.
 */
export async function saveStudyNotes(input: {
  courseId: string;
  lessonId: string;
  notesMd: string;
  mode: "replace" | "append";
  confirmExisting?: boolean;
}): Promise<{ saved?: true; needsConfirmation?: true; error?: string }> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const supabase = await createClient();
  const { data: lesson } = await supabase
    .from("lessons")
    .select("content_md")
    .eq("id", parsed.data.lessonId)
    .eq("course_id", parsed.data.courseId)
    .maybeSingle();
  if (!lesson) return { error: "Lesson not found." };

  const existing = lesson.content_md ?? "";
  const hasExisting = existing.trim().length > 0;
  if (hasExisting && !parsed.data.confirmExisting) return { needsConfirmation: true };

  const next =
    hasExisting && parsed.data.mode === "append"
      ? `${existing.trimEnd()}\n\n## Study notes\n\n${parsed.data.notesMd}`
      : parsed.data.notesMd;

  const { error } = await supabase
    .from("lessons")
    .update({ content_md: next })
    .eq("id", parsed.data.lessonId)
    .eq("course_id", parsed.data.courseId);
  if (error) return { error: error.message };
  revalidatePath(`/courses/${parsed.data.courseId}/manage/lessons/${parsed.data.lessonId}`);
  revalidatePath(`/courses/${parsed.data.courseId}`);
  return { saved: true };
}
