// Unit tests for migration 049.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./049_lectern_announcement_sends.sql", import.meta.url), "utf8");

describe("migration 049 announcement_sends", () => {
  it("is idempotent per (tenant, announcement, email)", () => {
    expect(sql).toContain("unique (tenant_id, announcement, email)");
  });
  it("has RLS with the restrictive tenant policy and no API-role access", () => {
    expect(sql).toContain("enable row level security");
    expect(sql).toMatch(/create policy tenant_isolation[\s\S]*as restrictive for all/);
    expect(sql).toContain("revoke all on lectern.announcement_sends from anon, authenticated");
  });
  it("adds no delete policy or grant", () => {
    expect(sql.replace(/^--.*$/gm, "")).not.toMatch(/for delete|grant /i);
  });
});
