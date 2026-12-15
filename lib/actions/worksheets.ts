// Server actions: worksheets.
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireApproved } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/types";
import { answersToText, asForm, type Answers, type CheckResult } from "@/lib/curriculum/worksheet-form";

const MAX_ANSWERS_CHARS = 150_000;

const saveSchema = z.object({
  courseId: z.uuid(),
  assignmentId: z.uuid(),
  answers: z.record(z.string().regex(/^\d{1,2}$/), z.unknown()),
});

/** Drawings must live under the student's own submissions prefix for this assignment. */
function drawingsOk(answers: Answers, prefix: string): boolean {
  for (const v of Object.values(answers)) {
    const draw = (v as { draw?: unknown } | null)?.draw;
    if (draw !== undefined && draw !== "" && !(typeof draw === "string" && draw.startsWith(prefix) && !draw.includes(".."))) {
      return false;
    }
  }
  return true;
}

/**
 * Autosave the viewer's draft answers for a worksheet. Client-called (debounced + on blur), so it
 * never revalidates. RLS lets only the owner write, and only until the submission is graded.
 * Update-then-insert (PostgREST cannot target the unique constraint with column-level grants).
 */
export async function saveWorksheetResponse(input: {
  courseId: string;
  assignmentId: string;
  answers: Answers;
}): Promise<{ error?: string }> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { error: "Couldn't save your answers." };
  const { courseId, assignmentId, answers } = parsed.data;
  if (JSON.stringify(answers).length > MAX_ANSWERS_CHARS) return { error: "Your answers are too long to save." };
  const profile = await requireApproved();
  if (!drawingsOk(answers, `submissions/${courseId}/${assignmentId}/${profile.id}/`)) {
    return { error: "Couldn't save your answers." };
  }
  const supabase = await createClient();

  const update = async (): Promise<{ found: boolean; error?: string }> => {
    const { data, error } = await supabase
      .from("worksheet_responses")
      .update({ answers: answers as NonNullable<Json> })
      .eq("assignment_id", assignmentId)
      .eq("student_id", profile.id)
      .select("id");
    if (error) return { found: false, error: error.message };
    return { found: (data?.length ?? 0) > 0 };
  };
  const first = await update();
  if (first.error) return { error: "Couldn't save. This worksheet may already be graded." };
  if (first.found) return {};
  const { error: insertError } = await supabase
    .from("worksheet_responses")
    .insert({ assignment_id: assignmentId, answers: answers as NonNullable<Json> });
  if (!insertError) return {};
  if (insertError.code === "23505") {
    const retry = await update();
    if (retry.found) return {};
  }
  return { error: "Couldn't save your answers." };
}

const idsSchema = z.object({ courseId: z.uuid(), assignmentId: z.uuid() });

/**
 * Turn the SAVED draft into the assignment submission. The readable body is built here from what
 * is stored (never from client text), then submit_worksheet grades the objective items against the
 * staff-only key and upserts the submission. Returns right/wrong flags only, never the key.
 */
export async function submitWorksheet(input: {
  courseId: string;
  assignmentId: string;
}): Promise<{ error?: string; result?: CheckResult }> {
  const parsed = idsSchema.safeParse(input);
  if (!parsed.success) return { error: "Couldn't submit." };
  const { courseId, assignmentId } = parsed.data;
  const profile = await requireApproved();
  const supabase = await createClient();

  const [{ data: assignment }, { data: response }] = await Promise.all([
    supabase.from("assignments").select("worksheet_form").eq("id", assignmentId).eq("course_id", courseId).maybeSingle(),
    supabase.from("worksheet_responses").select("answers").eq("assignment_id", assignmentId).eq("student_id", profile.id).maybeSingle(),
  ]);
  const form = asForm(assignment?.worksheet_form);
  if (!form) return { error: "This worksheet isn't available." };
  if (!response) return { error: "Answer at least one item before submitting." };

  const body = answersToText(form, response.answers as Answers);
  const { data, error } = await supabase.rpc("submit_worksheet", {
    p_assignment_id: assignmentId,
    p_body_text: body,
  });
  if (error) {
    return {
      error: error.message.includes("already graded")
        ? "This submission is already graded and can no longer be changed."
        : "Couldn't submit your worksheet. Please try again.",
    };
  }
  revalidatePath(`/courses/${courseId}/assignments/${assignmentId}`);
  revalidatePath(`/courses/${courseId}/assignments`);
  return { result: data as unknown as CheckResult };
}

/** "Try again": clears the draft and starts the next attempt, which re-shuffles the answer order. */
export async function restartWorksheet(input: {
  courseId: string;
  assignmentId: string;
}): Promise<{ error?: string; attempt?: number }> {
  const parsed = idsSchema.safeParse(input);
  if (!parsed.success) return { error: "Couldn't restart." };
  await requireApproved();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("restart_worksheet", { p_assignment_id: parsed.data.assignmentId });
  if (error) {
    return {
      error: error.message.includes("already graded")
        ? "This worksheet is already graded."
        : "Couldn't start a new attempt.",
    };
  }
  revalidatePath(`/courses/${parsed.data.courseId}/assignments/${parsed.data.assignmentId}`);
  return { attempt: data as number };
}
