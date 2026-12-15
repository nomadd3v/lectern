// Generate fillable worksheets with the real model and save them (form + staff key) in a course.
//   node --env-file=.env.local --experimental-strip-types scripts/seed-fillable-worksheets.mts <courseId> <source.md> "<Label>" <presetKey> [...more presetKeys]
// Needs ANTHROPIC_API_KEY and SUPABASE_SERVICE_ROLE_KEY. Writes to PROD when pointed at it.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { AnthropicProvider } from "../lib/ai/anthropic.ts";
import { resolvePreset } from "../lib/curriculum/presets/index.ts";
import { renderWorksheet } from "../lib/curriculum/worksheet.ts";
import { buildForm } from "../lib/curriculum/worksheet-form.ts";

const [courseId, sourcePath, label, ...presets] = process.argv.slice(2);
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  db: { schema: "lectern" },
  auth: { persistSession: false },
});
const text = readFileSync(sourcePath, "utf8");
const provider = new AnthropicProvider();
for (const key of presets) {
  const preset = resolvePreset(key);
  const ws = await provider.generateWorksheet(text, preset);
  const opts = { leaderRead: preset.worksheet.leaderRead, essayWords: preset.worksheet.essayWords };
  const { studentMd, keyMd } = renderWorksheet(ws, opts);
  const { form, key: keyJson } = buildForm(ws, { ...opts, seed: ws.title });
  const title = `${label} — ${preset.label} — Fillable worksheet`;
  const { data: a, error } = await sb.from("assignments").insert({
    course_id: courseId, title, instructions_md: studentMd, points_possible: 100,
    is_required_for_completion: false, worksheet_form: form as never,
  }).select("id").single();
  if (error) throw error;
  const { error: ke } = await sb.from("assignment_answer_keys").insert({
    assignment_id: a!.id, answer_key_md: keyMd, preset_key: preset.key, key_json: keyJson as never,
  });
  if (ke) throw ke;
  console.log(JSON.stringify({ title, id: a!.id, types: ws.activities.map((x) => x.type) }));
}
