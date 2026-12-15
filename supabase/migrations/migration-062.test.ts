// Unit tests for migration 062.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./062_lectern_member_directory_mask_email_names.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/062_lectern_member_directory_mask_email_names.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 062 mask email-shaped names", () => {
  it("nulls names containing @ for non-staff only", () => {
    expect(code).toMatch(/case when lectern\.is_staff\(\) or position\('@' in coalesce\(p\.full_name, ''\)\) = 0\s+then p\.full_name end as full_name/);
  });
  it("keeps 060's columns and isolation filter, no email", () => {
    expect(code).toContain("p.tenant_id = lectern.current_tenant_id()");
    expect(code).toContain("lectern.member_role() is not null");
    expect(code).not.toMatch(/p\.email/);
  });
  it("changes no grant or policy", () => {
    expect(code).not.toMatch(/grant|revoke|policy/i);
  });
  it("rollback restores the unmasked view", () => {
    expect(down).toContain("select p.id, p.tenant_id, p.full_name, p.avatar_url, p.role");
  });
});
