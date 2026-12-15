// Shared helpers for the ingestion server actions (ingest.ts, ingest-accept.ts, ingest-assist.ts).
// Not a "use server" module: these are internal helpers, not callable from the client.

import { createClient } from "@/lib/supabase/server";
import { AiBudgetError, withAiBudget } from "@/lib/ai/spend-guard";
import { isPresetKey, resolvePreset } from "@/lib/curriculum/presets";

/** Run an AI-backed step under the spend guard (input cap, daily call cap,
 *  usage log — lib/ai/spend-guard.ts). Throws AiBudgetError when over budget. */
export async function guarded<T>(
  task: string,
  courseId: string,
  inputChars: number,
  simulated: boolean,
  fn: () => Promise<T>
): Promise<T> {
  const supabase = await createClient();
  return withAiBudget(supabase, { task, courseId, inputChars, simulated }, fn);
}

export function budgetMessage(e: unknown): string | null {
  return e instanceof AiBudgetError ? e.message : null;
}

/** Effective preset: explicit per-import pick, else the course's, else the tenant default, else the
 *  registry default. Unknown keys fall through (never trusted from the client). */
export async function presetFor(courseId: string, pick?: string | null) {
  if (isPresetKey(pick)) return resolvePreset(pick);
  const supabase = await createClient();
  const [{ data: course }, { data: tenant }] = await Promise.all([
    supabase.from("courses").select("curriculum_preset").eq("id", courseId).maybeSingle(),
    supabase.from("tenants").select("default_curriculum_preset").limit(1).maybeSingle(),
  ]);
  return resolvePreset(course?.curriculum_preset, tenant?.default_curriculum_preset);
}
