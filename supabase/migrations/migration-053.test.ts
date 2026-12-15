// Unit tests for migration 053.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./053_lectern_course_lecturer_name.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/053_lectern_course_lecturer_name.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 053 courses.lecturer_name", () => {
  it("adds exactly one nullable text column to courses, no default", () => {
    expect(code.match(/alter table /g)).toHaveLength(1);
    expect(code).toMatch(/alter table lectern\.courses\s+add column lecturer_name text\s/);
    expect(code).not.toMatch(/not null|default/i);
  });
  it("is additive: no policy, grant, drop, delete or rewrite", () => {
    expect(code).not.toMatch(/create policy|drop policy|\bgrant\b|\brevoke\b/i);
    expect(code).not.toMatch(/\bdrop\s+(table|column|policy|function)/i);
    expect(code).not.toMatch(/\bdelete\s+from\b|\bupdate\s+lectern/i);
    expect(code).not.toMatch(/create or replace/i);
  });
  it("is one short transaction", () => {
    expect(code).toMatch(/begin;\s+set local lock_timeout = '5s';/);
    expect(code).toMatch(/notify pgrst, 'reload schema';\s+commit;/);
  });
  it("rollback drops the column", () => {
    expect(down).toMatch(/alter table lectern\.courses drop column if exists lecturer_name/);
  });
});
