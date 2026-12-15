import "server-only";
import { getProfile, viewingAsStudent } from "@/lib/auth";

/**
 * Admin preview of visitor-facing pages (ADR-019).
 *
 * Several public surfaces branch on who is looking — /apply shows the
 * magic-link entry to a stranger and "you're already a member" to anyone with
 * an account. That is right for visitors and useless for staff: an admin can
 * never see the page they are actually publishing without signing out or
 * opening a private window.
 *
 * `?preview=<state>` renders the branch the admin asks for. It is a RENDER
 * override only — it grants no data access (RLS is untouched), and any form it
 * shows is inert. Ignored for everyone who is not an admin, and deliberately
 * ignored while viewing-as-student, so that mode keeps telling the truth.
 */
export const APPLY_PREVIEW_STATES = [
  "entry",
  "sent",
  "form",
  "submitted",
  "accepted",
  "rejected",
] as const;

export type ApplyPreviewState = (typeof APPLY_PREVIEW_STATES)[number];

export async function applyPreviewState(
  raw: string | undefined
): Promise<ApplyPreviewState | null> {
  if (!raw) return null;
  if (!APPLY_PREVIEW_STATES.includes(raw as ApplyPreviewState)) return null;
  const profile = await getProfile();
  if (profile?.role !== "admin") return null;
  if (await viewingAsStudent()) return null;
  return raw as ApplyPreviewState;
}
