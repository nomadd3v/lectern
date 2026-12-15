// Unit tests for migration 043.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./043_lectern_charge_race_and_scope.sql", import.meta.url),
  "utf8"
);

describe("migration 043 (written, not applied)", () => {
  it("adds in-flight unique indexes for registration and course", () => {
    expect(sql).toMatch(/registration_payments_one_open_reg[\s\S]*status in \('pending', 'paid'\)/);
    expect(sql).toMatch(/registration_payments_one_open_course[\s\S]*status in \('pending', 'paid'\)/);
  });
  it("blocks instructors from course_fee_cents / instructor_id", () => {
    expect(sql).toMatch(/guard_course_admin_columns/);
    expect(sql).toMatch(/course_fee_cents is distinct from/);
    expect(sql).toMatch(/is_admin\(\)/);
  });
  it("tenant-scopes applications storage policies (seminary left alone: no tenant in path)", () => {
    expect(sql).not.toMatch(/create policy lectern_storage_seminary/);
    for (const p of [
      "lectern_storage_applications_select",
      "lectern_storage_applications_insert",
    ]) {
      expect(sql).toContain(p);
    }
    expect(sql.match(/current_tenant_id\(\)/g)!.length).toBeGreaterThanOrEqual(2);
  });
});
