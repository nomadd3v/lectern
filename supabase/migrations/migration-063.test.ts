// Unit tests for migration 063.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./063_lectern_discussion_rich_text.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/063_lectern_discussion_rich_text.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 063 discussion body_json", () => {
  it("adds one nullable jsonb column to each of threads and replies, no default", () => {
    expect(code.match(/alter table /g)).toHaveLength(2);
    expect(code).toMatch(/alter table lectern\.discussion_threads\s+add column body_json jsonb\s/);
    expect(code).toMatch(/alter table lectern\.discussion_replies\s+add column body_json jsonb\s/);
    expect(code).not.toMatch(/not null|default/i);
  });
  it("caps the document at 100 KB and requires an object", () => {
    expect(code.match(/jsonb_typeof\(body_json\) = 'object'/g)).toHaveLength(2);
    expect(code.match(/char_length\(body_json::text\) <= 102400/g)).toHaveLength(2);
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
  it("rollback drops both columns", () => {
    expect(down).toMatch(/alter table lectern\.discussion_threads drop column if exists body_json/);
    expect(down).toMatch(/alter table lectern\.discussion_replies drop column if exists body_json/);
  });
});
