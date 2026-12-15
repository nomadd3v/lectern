"use server";

// The one letter-grade cutoff table (ADR-017). Admin-only; the scale is
// global, so every course and every transcript reads the same bands.
// Soft delete via the soft_delete RPC's `grade_scale_band` branch, which
// refuses to let the scale shrink below two bands.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/actions/auth";

const bandSchema = z.object({
  minPct: z.coerce
    .number()
    .min(0, "Cutoff must be between 0 and 100")
    .max(100, "Cutoff must be between 0 and 100"),
  letter: z.string().trim().min(1, "Letter is required").max(4, "Letter is too long"),
});

function revalidateGradeSurfaces(): void {
  revalidatePath("/admin/grade-scale");
  revalidatePath("/grades");
  revalidatePath("/transcripts");
  revalidatePath("/certificates");
}

export async function createGradeBand(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  await requireStaff();
  const parsed = bandSchema.safeParse({
    minPct: formData.get("minPct"),
    letter: formData.get("letter"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase
    .from("grade_scale_bands")
    .insert({ min_pct: parsed.data.minPct, letter: parsed.data.letter });
  if (error) {
    return {
      error: error.message.includes("grade_scale_bands_min_pct_live_idx")
        ? "Another band already starts at that percentage."
        : error.message,
    };
  }
  revalidateGradeSurfaces();
  return null;
}

export async function updateGradeBand(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  await requireStaff();
  const bandId = z.uuid().parse(formData.get("bandId"));
  const parsed = bandSchema.safeParse({
    minPct: formData.get("minPct"),
    letter: formData.get("letter"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase
    .from("grade_scale_bands")
    .update({ min_pct: parsed.data.minPct, letter: parsed.data.letter })
    .eq("id", bandId);
  if (error) {
    return {
      error: error.message.includes("grade_scale_bands_min_pct_live_idx")
        ? "Another band already starts at that percentage."
        : error.message,
    };
  }
  revalidateGradeSurfaces();
  return null;
}

// Spreadsheet-style batch save (grade-scale-grid): one call persists every
// edited row and every new row. Rows are written sequentially; a cutoff
// collision (unique live min_pct) surfaces as a FormState error.
const gridSchema = z.array(
  z.object({
    id: z.uuid().optional(),
    letter: z.string().trim().min(1, "Every row needs a letter").max(4, "Letter is too long"),
    minPct: z.coerce
      .number()
      .min(0, "Cutoffs must be between 0 and 100")
      .max(100, "Cutoffs must be between 0 and 100"),
  })
);

export async function saveGradeScale(rows: unknown): Promise<FormState> {
  await requireStaff();
  const parsed = gridSchema.safeParse(rows);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const cutoffs = parsed.data.map((r) => r.minPct);
  if (new Set(cutoffs).size !== cutoffs.length) {
    return { error: "Two rows have the same cutoff — each band needs its own." };
  }

  const supabase = await createClient();
  for (const row of parsed.data) {
    const { error } = row.id
      ? await supabase
          .from("grade_scale_bands")
          .update({ letter: row.letter, min_pct: row.minPct })
          .eq("id", row.id)
      : await supabase
          .from("grade_scale_bands")
          .insert({ letter: row.letter, min_pct: row.minPct });
    if (error) {
      return {
        error: error.message.includes("grade_scale_bands_min_pct_live_idx")
          ? `Couldn't save "${row.letter}" — another band already starts at ${row.minPct}%.`
          : error.message,
      };
    }
  }
  revalidateGradeSurfaces();
  return null;
}

/** Soft delete; the RPC keeps at least two bands so a grade always has a letter. */
export async function deleteGradeBand(formData: FormData): Promise<void> {
  await requireStaff();
  const bandId = z.uuid().parse(formData.get("bandId"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "grade_scale_band",
    p_id: bandId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  revalidateGradeSurfaces();
}
