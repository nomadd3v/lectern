// Unit tests for migration 056.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./056_lectern_ai_usage_log.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/056_lectern_ai_usage_log.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 056 ai_usage_log", () => {
  it("creates exactly one table", () => {
    expect(code.match(/create table /g)).toHaveLength(1);
  });
  it("is append-only: no update/delete policy, both revoked", () => {
    expect(code).not.toMatch(/for (update|delete)\b/);
    expect(code).toContain("revoke update, delete on lectern.ai_usage_log from authenticated");
    expect(code).toContain("revoke all on lectern.ai_usage_log from anon");
  });
  it("only lets staff insert their own rows", () => {
    expect(code).toMatch(/for insert with check \(lectern\.is_staff\(\) and user_id = auth\.uid\(\)\)/);
  });
  it("has the restrictive tenant_isolation policy", () => {
    expect(code).toMatch(/create policy tenant_isolation[\s\S]*as restrictive for all/);
  });
  it("the cap function is definer, pinned search_path, not public", () => {
    expect(code).toMatch(/security definer set search_path = ''/);
    expect(code).toContain("revoke all on function lectern.ai_calls_last_24h() from public, anon");
  });
  it("rollback drops what it made", () => {
    expect(down).toContain("drop table if exists lectern.ai_usage_log");
    expect(down).toContain("drop function if exists lectern.ai_calls_last_24h()");
  });
});
