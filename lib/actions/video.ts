// Server actions: video.
"use server";

import { z } from "zod";
import { requireApproved } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { grantLessonPlayback } from "@/lib/video/playback";

const renewSchema = z.object({ courseId: z.uuid(), lessonId: z.uuid() });

export type RenewResult =
  | { ok: true; embedUrl: string; expiresAt: string }
  | { ok: false; error: string };

/** Mint a fresh playback token when the viewer's 6 h one has run out (ADR-025). */
export async function renewLessonPlayback(
  courseId: string,
  lessonId: string
): Promise<RenewResult> {
  const parsed = renewSchema.safeParse({ courseId, lessonId });
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const profile = await requireApproved();
  if (!(await rateLimit(`video-renew:${profile.id}`, { limit: 30, windowSeconds: 3600 }))) {
    return { ok: false, error: "Too many requests. Try again in a few minutes." };
  }
  try {
    const r = await grantLessonPlayback(parsed.data.courseId, parsed.data.lessonId);
    if (!r.ok) return { ok: false, error: "You can no longer watch this video." };
    return { ok: true, ...r.grant };
  } catch {
    return { ok: false, error: "Could not renew playback. Reload the page." };
  }
}
