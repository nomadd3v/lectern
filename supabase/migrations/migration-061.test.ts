// Unit tests for migration 061.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./061_lectern_profiles_pii_staff_only.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/061_lectern_profiles_pii_staff_only.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 061 profiles PII staff-only", () => {
  it("drops the any-member clause from profiles_select", () => {
    expect(code).toMatch(/create policy profiles_select on lectern\.profiles for select/);
    expect(code).not.toMatch(/member_role\(\) is not null/);
  });
  it("keeps self, admin and the instructors' previous reach", () => {
    expect(code).toContain("id = auth.uid()");
    expect(code).toContain("lectern.is_admin()");
    expect(code).toContain("lectern.is_staff() and (status = 'approved' or role = 'student')");
  });
  it("touches no other policy or grant (profiles_update unchanged)", () => {
    expect(code.match(/create policy/g)).toHaveLength(1);
    expect(code).not.toMatch(/grant|revoke|profiles_update/i);
  });
  it("rollback restores the 028 member clause", () => {
    expect(down).toContain("lectern.member_role() is not null and status = 'approved'");
  });
});
