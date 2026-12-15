// Unit tests for migration 052.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./052_lectern_lesson_notes.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/052_lectern_lesson_notes.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 052 lesson_notes", () => {
  it("creates exactly one table, capped at 50k chars", () => {
    expect(code.match(/create table /g)).toHaveLength(1);
    expect(code).toContain("char_length(body_md) <= 50000");
  });
  it("allows one active note per student per lesson", () => {
    expect(code).toMatch(/create unique index[\s\S]*\(student_id, lesson_id\)\s+where deleted_at is null/);
  });
  it("is owner-only: select, insert and update, none of them staff-aware", () => {
    expect(code).toMatch(/lesson_notes_select[\s\S]*for select using \(student_id = auth\.uid\(\) and deleted_at is null\)/);
    expect(code).toMatch(/lesson_notes_insert[\s\S]*for insert with check \(\s*student_id = auth\.uid\(\)/);
    expect(code).toMatch(/lesson_notes_update[\s\S]*using \(student_id = auth\.uid\(\) and deleted_at is null\)/);
    expect(code).not.toMatch(/for delete\b/);
    expect(code).not.toMatch(/is_staff|is_admin|is_course_instructor/);
  });
  it("has the restrictive tenant_isolation policy", () => {
    expect(code).toMatch(/create policy tenant_isolation[\s\S]*as restrictive for all/);
  });
  it("revokes everything from anon and delete from authenticated", () => {
    expect(code).toContain("revoke all on lectern.lesson_notes from anon");
    expect(code).toContain("revoke delete on lectern.lesson_notes from authenticated");
  });
  it("never deletes rows and touches no existing object", () => {
    expect(code).not.toMatch(/\bdelete\s+from\b/i);
    expect(code).not.toMatch(/\bdrop\s+(table|policy|function)/i);
    for (const m of code.matchAll(/\balter\s+table\s+(\S+)/gi)) expect(m[1]).toBe("lectern.lesson_notes");
    expect(code).not.toMatch(/create or replace/i);
  });
  it("is one short transaction", () => {
    expect(code).toMatch(/begin;\s+set local lock_timeout = '5s';/);
    expect(code).toMatch(/notify pgrst, 'reload schema';\s+commit;/);
  });
  it("rollback drops the table", () => {
    expect(down).toMatch(/drop table if exists lectern\.lesson_notes;/);
  });
});
