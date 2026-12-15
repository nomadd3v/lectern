// Unit tests for migration 060.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./060_lectern_member_directory.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/060_lectern_member_directory.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 060 member_directory", () => {
  const select = code.slice(code.indexOf("select"), code.indexOf("comment on"));
  it("exposes names/avatars only, never email", () => {
    expect(select).toMatch(/p\.id, p\.tenant_id, p\.full_name, p\.avatar_url, p\.role/);
    expect(select).not.toMatch(/email/i);
  });
  it("re-implements isolation: own tenant, approved caller, approved rows", () => {
    expect(select).toContain("p.status = 'approved'");
    expect(select).toContain("lectern.is_staff() and p.role = 'student'");
    expect(select).toContain("p.tenant_id = lectern.current_tenant_id()");
    expect(select).toContain("lectern.member_role() is not null");
  });
  it("is read-only for authenticated and closed to anon", () => {
    expect(code).toMatch(/revoke all on lectern\.member_directory from public, anon, authenticated/);
    expect(code).toMatch(/grant select on lectern\.member_directory to authenticated, service_role;/);
    expect(code).not.toMatch(/grant (insert|update|delete|all)/i);
  });
  it("leaves profiles policies alone (that is 061)", () => {
    expect(code).not.toMatch(/policy/i);
  });
  it("rollback drops the view", () => {
    expect(down).toContain("drop view if exists lectern.member_directory");
  });
});
