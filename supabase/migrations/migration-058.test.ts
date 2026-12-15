// Unit tests for migration 058.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./058_lectern_fillable_worksheets.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/058_lectern_fillable_worksheets.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 058 fillable worksheets", () => {
  it("adds the student-safe form and the staff key column, additively", () => {
    expect(code).toContain("alter table lectern.assignments add column worksheet_form jsonb");
    expect(code).toContain("alter table lectern.assignment_answer_keys add column key_json jsonb");
    expect(code).not.toMatch(/\bdrop\s+(table|policy|column)/i);
    expect(code).not.toMatch(/\bdelete\s+from\b/i);
  });
  it("worksheet_responses: one per student, size-capped, composite tenant FK", () => {
    expect(code).toContain("unique (assignment_id, student_id)");
    expect(code).toContain("<= 200000");
    expect(code).toContain("references lectern.assignments (id, tenant_id)");
  });
  it("owner writes, staff only read, no delete policy or grant", () => {
    expect(code).not.toMatch(/for delete/);
    expect(code).toMatch(/worksheet_responses_select[\s\S]*is_course_instructor/);
    const ins = code.match(/create policy worksheet_responses_insert[\s\S]*?\n  \);\n/)![0];
    const upd = code.match(/create policy worksheet_responses_update[\s\S]*?with check \(student_id = auth\.uid\(\)\);/)![0];
    expect(ins).toContain("student_id = auth.uid()");
    expect(upd).toContain("student_id = auth.uid()");
    expect(upd).not.toContain("is_course_instructor");
  });
  it("the client can write only answers: result, submitted_at, attempt are RPC-only", () => {
    expect(code).toContain("revoke insert, update, delete on lectern.worksheet_responses from authenticated");
    expect(code).toContain("grant insert (assignment_id, answers) on lectern.worksheet_responses");
    expect(code).toContain("grant update (answers) on lectern.worksheet_responses");
    expect(code).toContain("revoke all on lectern.worksheet_responses from anon");
  });
  it("has the restrictive tenant_isolation policy", () => {
    expect(code).toMatch(/create policy tenant_isolation[\s\S]*as restrictive for all/);
  });
  it("submit_worksheet is a definer with tenant, enrollment and graded guards, and never writes score", () => {
    const fn = code.match(/function lectern\.submit_worksheet[\s\S]*?\n\$\$;/)![0];
    expect(fn).toContain("security definer set search_path = ''");
    expect(fn).toContain("a.tenant_id = v_tenant");
    expect(fn).toMatch(/is_enrolled\(v_course\) or lectern\.is_course_instructor\(v_course\)/);
    expect(fn).toContain("already graded");
    expect(fn).not.toMatch(/\bscore\s*=\s*v_|set score|, score\b.*values/);
    expect(code).toContain("revoke execute on function lectern.submit_worksheet(uuid, text) from public, anon");
  });
  it("restart_worksheet bumps the attempt behind the same guards", () => {
    const fn = code.match(/function lectern\.restart_worksheet[\s\S]*?\n\$\$;/)![0];
    expect(fn).toContain("attempt = attempt + 1");
    expect(fn).toContain("already graded");
    expect(code).toContain("revoke execute on function lectern.restart_worksheet(uuid) from public, anon");
  });
  it("is one short transaction", () => {
    expect(code).toMatch(/begin;\s+set local lock_timeout = '5s';/);
    expect(code).toMatch(/notify pgrst, 'reload schema';\s+commit;/);
  });
  it("rollback drops what it made", () => {
    for (const s of ["drop function if exists lectern.submit_worksheet", "drop function if exists lectern.restart_worksheet",
      "drop table if exists lectern.worksheet_responses", "drop column if exists key_json", "drop column if exists worksheet_form"])
      expect(down).toContain(s);
  });
});
