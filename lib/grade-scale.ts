// Library module: grade scale.
import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/types";

type GradeScaleBandRow =
  Database["lectern"]["Tables"]["grade_scale_bands"]["Row"];
import { cache } from "react";
import { DEFAULT_GRADE_SCALE, type GradeBand } from "@/lib/grades";

/**
 * The one letter-grade cutoff table (ADR-017), read once per request.
 * EVERY surface that renders a grade reads it from here — no component may
 * hardcode a cutoff. Falls back to DEFAULT_GRADE_SCALE if the table is empty
 * or unreadable, so a grade always gets a letter.
 */
export const getGradeScale = cache(async (): Promise<GradeBand[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("grade_scale_bands")
    .select("min_pct, letter")
    .order("min_pct", { ascending: false });
  if (!data || data.length === 0) return DEFAULT_GRADE_SCALE;
  return data.map((b) => ({ minPct: Number(b.min_pct), letter: b.letter }));
});

/** Full band rows (ids included) for the admin editor. */
export async function listGradeScaleBands(): Promise<GradeScaleBandRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("grade_scale_bands")
    .select("*")
    .order("min_pct", { ascending: false });
  return (data ?? []).map((b) => ({ ...b, min_pct: Number(b.min_pct) }));
}
