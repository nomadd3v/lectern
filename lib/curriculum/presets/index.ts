// Preset registry. Core code imports `CurriculumPreset` (types.ts) and the functions below, never an
// individual preset. A module that owns its own presets would register them here (phase 2).
import type { ActivityPlanEntry, ActivityType, CurriculumPreset } from "./types.ts";
import { seminary } from "./seminary.ts";
import { bibleCollege } from "./bible-college.ts";
import { youngAdults } from "./young-adults.ts";
import { youth } from "./youth.ts";
import { kidsOlder } from "./kids-older.ts";
import { kidsYounger } from "./kids-younger.ts";
import { smallGroup } from "./small-group.ts";

export type { CurriculumPreset, ActivityType, ActivityPlanEntry } from "./types.ts";
export { ACTIVITY_TYPES } from "./types.ts";

export const PRESETS: readonly CurriculumPreset[] = [
  seminary,
  bibleCollege,
  youngAdults,
  youth,
  kidsOlder,
  kidsYounger,
  smallGroup,
];

export const PRESET_KEYS: readonly string[] = PRESETS.map((p) => p.key);

/** Used when neither the import, the course nor the tenant names a preset. */
export const DEFAULT_PRESET_KEY = "bible-college";

export function isPresetKey(k: unknown): k is string {
  return typeof k === "string" && PRESET_KEYS.includes(k);
}

/** First valid key wins (import override, course, tenant default); otherwise the default preset. */
export function resolvePreset(...keys: (string | null | undefined)[]): CurriculumPreset {
  for (const k of keys) {
    const hit = PRESETS.find((p) => p.key === k);
    if (hit) return hit;
  }
  return PRESETS.find((p) => p.key === DEFAULT_PRESET_KEY)!;
}

const GATED: Partial<Record<ActivityType, keyof CurriculumPreset["include"]>> = {
  scripture_lookup: "scriptureLookups",
  memory_verse: "memoryVerse",
  discussion: "discussion",
  prayer: "prayer",
};

/** The preset's worksheet plan after the include toggles are applied. */
export function worksheetPlan(p: CurriculumPreset): ActivityPlanEntry[] {
  return p.worksheet.activities.filter((a) => {
    const flag = GATED[a.type];
    if (flag && !p.include[flag]) return false;
    if (a.type === "essay" && p.worksheet.essayWords <= 0) return false;
    return true;
  });
}
