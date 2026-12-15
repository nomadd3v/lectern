// Unit tests for migration 051.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./051_lectern_pipeline_events.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/051_lectern_pipeline_events.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 051 pipeline_events (written, applied only with the owner's go)", () => {
  it("creates exactly one table with the five kinds and lower-case emails", () => {
    expect(code.match(/create table /g)).toHaveLength(1);
    expect(code).toContain("kind in ('contacted', 'note', 'apply_link_sent', 'lead_archived', 'lead_restored')");
    expect(code).toContain("email = lower(email)");
    expect(code).toContain("char_length(note) <= 500");
  });
  it("is admin-only: select and insert, nothing else", () => {
    expect(code).toMatch(/pipeline_events_select[\s\S]*for select using \(lectern\.is_admin\(\) and deleted_at is null\)/);
    expect(code).toMatch(/pipeline_events_insert[\s\S]*for insert with check \(lectern\.is_admin\(\) and created_by = auth\.uid\(\)\)/);
    expect(code).not.toMatch(/for (update|delete)\b/);
  });
  it("has the restrictive tenant_isolation policy", () => {
    expect(code).toMatch(/create policy tenant_isolation[\s\S]*as restrictive for all/);
  });
  it("revokes everything from anon and update/delete from authenticated", () => {
    expect(code).toContain("revoke all on lectern.pipeline_events from anon");
    expect(code).toContain("revoke update, delete on lectern.pipeline_events from authenticated");
  });
  it("never deletes rows and touches no existing object", () => {
    expect(code).not.toMatch(/\bdelete\s+from\b/i);
    expect(code).not.toMatch(/\b(drop)\s+(table|policy|function)/i);
    for (const m of code.matchAll(/\balter\s+table\s+(\S+)/gi)) expect(m[1]).toBe("lectern.pipeline_events");
    expect(code).not.toMatch(/create or replace/i);
  });
  it("is one short transaction", () => {
    expect(code).toMatch(/begin;\s+set local lock_timeout = '5s';/);
    expect(code).toMatch(/notify pgrst, 'reload schema';\s+commit;/);
  });
  it("rollback drops the table", () => {
    expect(down).toMatch(/drop table if exists lectern\.pipeline_events;/);
  });
});
