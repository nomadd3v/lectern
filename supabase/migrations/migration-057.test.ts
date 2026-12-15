// Unit tests for migration 057.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRESET_KEYS } from "../../lib/curriculum/presets/index.ts";

const sql = readFileSync(new URL("./057_lectern_curriculum_presets.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/057_lectern_curriculum_presets.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 057 curriculum presets", () => {
  it("check constraints list exactly the keys in code", () => {
    const lists = [...code.matchAll(/in \(([^)]*)\)/g)].map((m) =>
      m[1].split(",").map((s) => s.trim().replace(/'/g, "")).sort()
    );
    expect(lists).toHaveLength(2);
    for (const l of lists) expect(l).toEqual([...PRESET_KEYS].sort());
  });
  it("answer keys are staff-only: no student path, no delete", () => {
    expect(code).not.toMatch(/for delete/);
    expect(code).not.toMatch(/is_approved|enrolled|student/);
    expect(code).toContain("revoke delete on lectern.assignment_answer_keys from authenticated");
    expect(code).toContain("revoke all on lectern.assignment_answer_keys from anon");
    expect((code.match(/is_course_instructor\(a\.course_id\)/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
  it("has the restrictive tenant_isolation policy and a composite tenant FK", () => {
    expect(code).toMatch(/create policy tenant_isolation[\s\S]*as restrictive for all/);
    expect(code).toContain("references lectern.assignments (id, tenant_id)");
  });
  it("rollback drops what it made", () => {
    expect(down).toContain("drop table if exists lectern.assignment_answer_keys");
    expect(down).toContain("drop column if exists curriculum_preset");
    expect(down).toContain("drop column if exists default_curriculum_preset");
  });
});
