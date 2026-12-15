// Library module: playback.
import "server-only";
import { isStaff, requireApproved } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadLessonLocks } from "@/lib/pacing-server";
import { getStudentBilling } from "@/lib/student-billing";
import { classificationWaived } from "@/lib/pricing";
import { createVideoProvider, isStreamConfigured, type PlaybackGrant } from "@/lib/video";
import { decidePlayback, payGateOn } from "@/lib/video/entitlement";

export const PLAYBACK_TTL_SECONDS = 6 * 60 * 60;

export type LessonPlayback =
  | { ok: true; grant: PlaybackGrant }
  | { ok: false; reason: "none" | "not-enrolled" | "unpaid" | "locked" };

/**
 * THE ONLY path that mints a playback token (ADR-025). Never trusts a uid from the client:
 * the lesson is re-read under the viewer's own RLS session (tenant, enrollment, published
 * are enforced there), then the same pacing lock the lesson page applies, then the
 * entitlement decision. Staff are allowed (view-as-student is UX only, ADR-004). Uses no
 * service role: every read is an own-row read.
 */
export async function grantLessonPlayback(
  courseId: string,
  lessonId: string
): Promise<LessonPlayback> {
  const profile = await requireApproved();
  if (!isStreamConfigured()) return { ok: false, reason: "none" };
  const supabase = await createClient();

  const { data: lesson } = await supabase
    .from("lessons")
    .select("id, published_at, stream_video_uid")
    .eq("id", lessonId)
    .eq("course_id", courseId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!lesson?.stream_video_uid) return { ok: false, reason: "none" };
  const staff = isStaff(profile);
  if (!staff && !lesson.published_at) return { ok: false, reason: "none" };

  let decision: ReturnType<typeof decidePlayback> = { allowed: true };
  if (!staff) {
    const [{ data: enrollment }, { data: course }, { data: paid }, billing, locks] =
      await Promise.all([
        supabase
          .from("enrollments")
          .select("status, completed_at")
          .eq("course_id", courseId)
          .eq("student_id", profile.id)
          .order("completed_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle(),
        supabase.from("courses").select("billing_enabled").eq("id", courseId).maybeSingle(),
        supabase
          .from("registration_payments")
          .select("id")
          .eq("student_id", profile.id)
          .eq("course_id", courseId)
          .eq("kind", "course")
          .eq("status", "paid")
          .is("deleted_at", null)
          .limit(1),
        getStudentBilling(supabase, profile.id),
        loadLessonLocks(supabase, profile.id, [courseId]),
      ]);
    if (locks.lockedLessonIds.has(lessonId)) return { ok: false, reason: "locked" };
    decision = decidePlayback({
      staff: false,
      enrollment: enrollment ?? null,
      billingEnabled: course?.billing_enabled === true,
      hasPaidCourseRow: (paid ?? []).length > 0,
      waived: classificationWaived(billing.classification),
      payGate: payGateOn(),
    });
  }
  if (!decision.allowed) return { ok: false, reason: decision.reason };

  const grant = await createVideoProvider().signPlayback({
    assetId: lesson.stream_video_uid,
    viewerId: profile.id,
    ttlSeconds: PLAYBACK_TTL_SECONDS,
  });
  return { ok: true, grant };
}
