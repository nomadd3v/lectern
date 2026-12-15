"use server";

// One-time restructure announcement, run from the deployed app (see lib/announcement-send.ts).
// Sends only when `confirm` equals ANNOUNCEMENT_KEY; anything else is a dry run.

import { z } from "zod";
import { ANNOUNCEMENT_KEY, parseSkipList } from "@/lib/announcement";
import { runRestructureAnnouncement, type AnnouncementResult } from "@/lib/announcement-send";
import { requireAdmin } from "@/lib/auth";

export type AnnouncementState = { error: string } | { result: AnnouncementResult } | null;

const schema = z.object({
  skip: z.string().max(10_000),
  confirm: z.string().max(200),
});

export async function sendRestructureAnnouncement(
  _prev: AnnouncementState,
  formData: FormData
): Promise<AnnouncementState> {
  await requireAdmin();
  const parsed = schema.safeParse({
    skip: String(formData.get("skip") ?? ""),
    confirm: String(formData.get("confirm") ?? ""),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const skip = parseSkipList(parsed.data.skip);
  if (skip.length > 50) return { error: "At most 50 addresses can be left out." };

  try {
    const result = await runRestructureAnnouncement({
      send: parsed.data.confirm.trim() === ANNOUNCEMENT_KEY,
      skip,
    });
    return { result };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Announcement run failed" };
  }
}
