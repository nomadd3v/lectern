// Server actions: notes.
"use server";

import { z } from "zod";
import { requireApproved } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadLessonLocks } from "@/lib/pacing-server";
import type { Json } from "@/lib/supabase/types";
import type { FormState } from "@/lib/actions/auth";
import { NOTE_JSON_MAX_CHARS, NOTE_MAX_CHARS, isEditorDoc } from "@/lib/notes";


const noteSchema = z.object({
  lessonId: z.uuid(),
  /** Plain-text projection of the note (stored in body_md). */
  body: z.string().max(NOTE_MAX_CHARS, "Notes are limited to 50,000 characters"),
  /** Serialized editor document (stored in body_json). */
  bodyJson: z.string().max(NOTE_JSON_MAX_CHARS, "This note is too large to save"),
});

/**
 * Save (upsert) the viewer's private note for a lesson. Client-called for autosave, so it
 * never revalidatePath's. Returns null on success (the client stamps its own "Saved" time).
 *
 * The lesson is read under the viewer's session, so RLS only returns it to someone who can see
 * it (published, and enrolled or alumni); a date or payment lock is then re-checked with the
 * same helper the lesson page uses. The partial unique index (one active note per student per
 * lesson) cannot be an ON CONFLICT target through PostgREST, so this is update-then-insert,
 * retrying the update if a concurrent save wins the insert.
 */
export async function saveLessonNote(input: {
  lessonId: string;
  body: string;
  bodyJson: string;
}): Promise<FormState> {
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { lessonId, body, bodyJson } = parsed.data;
  let doc: unknown;
  try {
    doc = JSON.parse(bodyJson);
  } catch {
    return { error: "Couldn't save your note." };
  }
  if (!isEditorDoc(doc)) return { error: "Couldn't save your note." };

  const profile = await requireApproved();
  const supabase = await createClient();

  const { data: lesson } = await supabase
    .from("lessons")
    .select("id, course_id")
    .eq("id", lessonId)
    .maybeSingle();
  if (!lesson) return { error: "You can't take notes on this lesson." };
  const { lockedLessonIds } = await loadLessonLocks(supabase, profile.id, [lesson.course_id]);
  if (lockedLessonIds.has(lessonId)) return { error: "This lesson has not unlocked yet." };

  const update = async (): Promise<{ found: boolean; error?: string }> => {
    const { data, error } = await supabase
      .from("lesson_notes")
      .update({ body_md: body, body_json: doc as Json })
      .eq("student_id", profile.id)
      .eq("lesson_id", lessonId)
      .is("deleted_at", null)
      .select("id");
    if (error) return { found: false, error: error.message };
    return { found: (data?.length ?? 0) > 0 };
  };

  const first = await update();
  if (first.error) return { error: "Couldn't save your note." };
  if (first.found) return null;

  const { error: insertError } = await supabase
    .from("lesson_notes")
    .insert({ student_id: profile.id, lesson_id: lessonId, body_md: body, body_json: doc as Json });
  if (!insertError) return null;
  if (insertError.code === "23505") {
    const retry = await update();
    if (retry.found) return null;
  }
  return { error: "Couldn't save your note." };
}
