// Unit tests for migration 048.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./048_lectern_tiers_and_instalments.sql", import.meta.url),
  "utf8"
);
const down = readFileSync(
  new URL("../rollback/048_lectern_tiers_and_instalments.down.sql", import.meta.url),
  "utf8"
);

describe("migration 048 (written, not applied)", () => {
  it("adds tier, plan, instalment, coverage and admin-fee columns", () => {
    for (const c of ["tier text", "plan text", "instalment_no smallint", "lessons_through smallint", "admin_fee_cents integer"]) {
      expect(sql).toContain(c);
    }
    expect(sql).toMatch(/\(plan = 'instalment'\) = \(instalment_no is not null\)/);
  });
  it("swaps the per-course unique indexes for per-instalment ones", () => {
    expect(sql).toMatch(/drop index if exists lectern\.registration_payments_one_open_course/);
    expect(sql).toMatch(/registration_payments_one_open_course[\s\S]*coalesce\(instalment_no, 0\)[\s\S]*'pending', 'paid'/);
    expect(sql).toMatch(/registration_payments_one_paid_course[\s\S]*coalesce\(instalment_no, 0\)/);
  });
  it("adds billing_enabled with a backfill and keeps the 043 guard lines", () => {
    expect(sql).toMatch(/billing_enabled boolean not null default false/);
    expect(sql).toMatch(/set billing_enabled = true where course_fee_cents is not null/);
    expect(sql).toMatch(/new\.course_fee_cents is distinct from old\.course_fee_cents/);
    expect(sql).toMatch(/new\.billing_enabled is distinct from old\.billing_enabled/);
  });
  it("guards client-written payment rows: nulls PayArc ids, only course rows, shape checks", () => {
    expect(sql).toMatch(/auth\.uid\(\) is null then\s+return new/);
    expect(sql).toMatch(/new\.payarc_order_id := null/);
    expect(sql).toMatch(/new\.payarc_charge_id := null/);
    expect(sql).toMatch(/new\.kind <> 'course'/);
    expect(sql).toMatch(/before insert on lectern\.registration_payments/);
  });
  it("never deletes or rewrites payment rows and adds no DELETE grant", () => {
    expect(sql).not.toMatch(/delete from lectern\.registration_payments/i);
    expect(sql).not.toMatch(/update lectern\.registration_payments/i);
    expect(sql).not.toMatch(/grant delete/i);
  });
  it("has a rollback that restores the 043 guard and indexes", () => {
    expect(down).toMatch(/guard_payment_insert/);
    expect(down).toMatch(/registration_payments_one_paid_course[\s\S]*\(student_id, course_id\)/);
    expect(down).toMatch(/drop column if exists billing_enabled/);
  });
});
