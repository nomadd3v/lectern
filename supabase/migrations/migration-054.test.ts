// Unit tests for migration 054.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./054_lectern_lesson_notes_rich.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/054_lectern_lesson_notes_rich.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 054 lesson_notes.body_json", () => {
  it("adds exactly one nullable jsonb column to lesson_notes, no default", () => {
    expect(code.match(/alter table /g)).toHaveLength(1);
    expect(code).toMatch(/alter table lectern\.lesson_notes\s+add column body_json jsonb\s/);
    expect(code).not.toMatch(/not null|default/i);
  });
  it("caps the document at 200 KB and requires an object", () => {
    expect(code).toContain("jsonb_typeof(body_json) = 'object'");
    expect(code).toContain("char_length(body_json::text) <= 204800");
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
    expect(down).toMatch(/alter table lectern\.lesson_notes drop column if exists body_json/);
  });
});
