// Unit tests for migration 055.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./055_lectern_pdf_rendition.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/055_lectern_pdf_rendition.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");
const TABLES = ["lesson_attachments", "course_resources", "seminary_resources"];

describe("migration 055 pdf_rendition_path", () => {
  it("adds one nullable text column to each file table, no default", () => {
    expect(code.match(/alter table /g)).toHaveLength(3);
    for (const t of TABLES) {
      expect(code).toMatch(new RegExp(`alter table lectern\\.${t}\\s+add column pdf_rendition_path text;`));
    }
    expect(code).not.toMatch(/not null|default/i);
  });
  it("is additive: no policy, grant, drop, delete or rewrite", () => {
    expect(code).not.toMatch(/create policy|drop policy|\bgrant\b|\brevoke\b/i);
    expect(code).not.toMatch(/\bdrop\s+(table|column|policy|function)/i);
    expect(code).not.toMatch(/\bdelete\s+from\b|\bupdate\s+lectern/i);
  });
  it("is one short transaction", () => {
    expect(code).toMatch(/begin;\s+set local lock_timeout = '5s';/);
    expect(code).toMatch(/notify pgrst, 'reload schema';\s+commit;/);
  });
  it("rollback drops all three columns", () => {
    for (const t of TABLES) {
      expect(down).toMatch(new RegExp(`alter table lectern\\.${t}\\s+drop column if exists pdf_rendition_path`));
    }
  });
});
