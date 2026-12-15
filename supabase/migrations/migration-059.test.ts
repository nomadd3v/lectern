// Unit tests for migration 059.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(new URL("./059_lectern_quiz_shuffle.sql", import.meta.url), "utf8");
const down = readFileSync(new URL("../rollback/059_lectern_quiz_shuffle.down.sql", import.meta.url), "utf8");
const code = sql.replace(/^--.*$/gm, "");

describe("migration 059 quiz shuffle", () => {
  it("adds a not-null boolean defaulting to on", () => {
    expect(code).toMatch(/add column shuffle_choices boolean not null default true/);
  });
  it("touches no policies, grants or the grading RPC", () => {
    expect(code).not.toMatch(/policy|grant|revoke|submit_quiz_attempt/i);
  });
  it("rollback drops the column", () => {
    expect(down).toContain("drop column if exists shuffle_choices");
  });
});
