"use server";

/**
 * In-app feedback from the FAB overlay (ADR-013b). An admin (incl. Mark) sends an
 * idea / problem / question from any page. Standard action shape: gate → zod →
 * insert → FormState. RLS (migration 019) is the real enforcement; the gate fails
 * fast. author_id is taken from the gated profile, never the client; user_agent is
 * read server-side. No revalidatePath — nothing renders feedback in the app yet.
 * Each note is emailed to FEEDBACK_NOTIFY_TO (comma-separated), else to admins.
 */

import { headers } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { sendFeedbackNotice } from "@/lib/email";
import { requireStaff } from "@/lib/auth";
import { isSafeInternalPath } from "@/lib/safe-redirect";
import type { FormState } from "@/lib/actions/auth";

const schema = z.object({
  kind: z.enum(["idea", "problem", "question"]),
  message: z.string().trim().min(3, "Please add a little more detail.").max(4000),
  // Only ever an in-app relative path; reject protocol-relative (//host) and
  // absolute URLs (open-redirect guard, same check as /auth/confirm's `next`).
  pagePath: z.string().optional(),
});

export async function submitFeedback(input: {
  kind: string;
  message: string;
  pagePath?: string;
}): Promise<FormState> {
  const profile = await requireStaff();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const raw = parsed.data.pagePath;
  const pagePath =
    isSafeInternalPath(raw) ? raw.slice(0, 512) : null;
  const userAgent = (await headers()).get("user-agent")?.slice(0, 512) ?? null;

  const supabase = await createClient();
  const { error } = await supabase.from("feedback").insert({
    author_id: profile.id,
    kind: parsed.data.kind,
    message: parsed.data.message,
    page_path: pagePath,
    user_agent: userAgent,
  });
  if (error) return { error: "Couldn’t send your note — please try again." };

  // Notify whoever maintains the LMS. Best-effort: send() never throws.
  let to = (process.env.FEEDBACK_NOTIFY_TO ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (to.length === 0) {
    const { data: admins } = await supabase
      .from("profiles")
      .select("email")
      .eq("role", "admin")
      .eq("status", "approved");
    to = (admins ?? []).map((a) => a.email).filter((e): e is string => Boolean(e));
  }
  await sendFeedbackNotice(to, {
    kind: parsed.data.kind,
    message: parsed.data.message,
    pagePath,
    userAgent,
    authorName: profile.full_name,
    authorEmail: profile.email,
  });

  return null;
}
