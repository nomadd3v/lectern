// Preset trial: run source texts through the real model tasks (same code the Import tab calls)
// under several curriculum presets, save each worksheet as an assignment (+ staff-only answer key)
// in a trial course, and log usage to ai_usage_log. Usage:
//   node --env-file=.env.local --experimental-strip-types scripts/preset-trial.mts <courseId> <out.json> \
//     "<Source label>|<path.md>|<preset,preset,preset>" ...
// Needs ANTHROPIC_API_KEY and SUPABASE_SERVICE_ROLE_KEY. Writes to PROD when pointed at it.
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { AnthropicProvider } from "../lib/ai/anthropic.ts";
import { runMetered } from "../lib/ai/meter.ts";
import { resolvePreset } from "../lib/curriculum/presets/index.ts";
import { renderWorksheet } from "../lib/curriculum/worksheet.ts";

const [courseId, outFile, ...specs] = process.argv.slice(2);
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  db: { schema: "lectern" },
  auth: { persistSession: false },
});
const { data: admin } = await sb.from("profiles").select("id").eq("email", "lms-admin-test@example.test").single();
const provider = new AnthropicProvider();
const results: unknown[] = [];

for (const spec of specs) {
  const [label, path, presetList] = spec.split("|");
  const text = readFileSync(path, "utf8");
  for (const key of presetList.split(",")) {
    const preset = resolvePreset(key);
    const t0 = Date.now();
    const lane = async <T,>(task: string, fn: () => Promise<T>) => {
      const { result, error, usage } = await runMetered(fn);
      await sb.from("ai_usage_log").insert({
        user_id: admin!.id, course_id: courseId, task: `preset-trial:${task}`, calls: usage.calls,
        input_chars: text.length, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens,
        cost_usd: Number(usage.costUsd.toFixed(5)), model: usage.model, ok: error === undefined,
      });
      if (error) throw error;
      return { result: result as T, cost: usage.costUsd, calls: usage.calls };
    };
    const [ws, qz, ql] = await Promise.all([
      lane("worksheet", () => provider.generateWorksheet(text, preset)),
      lane("graded-questions", () => provider.generateGradedQuestions(text, preset)),
      lane("quizlets", () => provider.generateQuizlets(text, preset)),
    ]);
    const { studentMd, keyMd } = renderWorksheet(ws.result, {
      leaderRead: preset.worksheet.leaderRead, essayWords: preset.worksheet.essayWords,
    });
    const title = `${label} — ${preset.label} — Worksheet`;
    const { data: a, error } = await sb.from("assignments").insert({
      course_id: courseId, title, instructions_md: studentMd, points_possible: 100, is_required_for_completion: false,
    }).select("id").single();
    if (error) throw error;
    await sb.from("assignment_answer_keys").insert({ assignment_id: a!.id, answer_key_md: keyMd, preset_key: preset.key });
    const run = {
      label, preset: preset.key, title, assignmentId: a!.id, seconds: (Date.now() - t0) / 1000,
      activities: ws.result.activities.map((x) => x.type), studentChars: studentMd.length,
      worksheetCost: ws.cost, quizCost: qz.cost, quizletCost: ql.cost, totalCost: ws.cost + qz.cost + ql.cost,
      quiz: qz.result, quizlets: ql.result.quizlets, studentMd, keyMd,
    };
    results.push(run);
    console.log(JSON.stringify({ title, secs: run.seconds, types: run.activities.length, cost: run.totalCost.toFixed(4), q: qz.result.questions.length, ql: ql.result.quizlets.length }));
    writeFileSync(outFile, JSON.stringify(results, null, 1));
  }
}
