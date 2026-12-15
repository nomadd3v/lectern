// Unit tests for migration 050.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("./050_lectern_archive_profiles.sql", import.meta.url),
  "utf8"
);
const down = readFileSync(
  new URL("../rollback/050_lectern_archive_profiles.down.sql", import.meta.url),
  "utf8"
);

describe("migration 050 (written, not applied)", () => {
  it("adds the two nullable archive columns", () => {
    expect(sql).toMatch(/add column if not exists archived_at timestamptz,/);
    expect(sql).toMatch(/add column if not exists archived_by uuid;/);
  });
  it("defines admin-only, tenant-scoped definer RPCs", () => {
    for (const fn of ["archive_profile", "restore_profile"]) {
      expect(sql).toMatch(
        new RegExp(`function lectern\\.${fn}\\(p_id uuid\\)[\\s\\S]*?security definer set search_path = ''`)
      );
      expect(sql).toMatch(new RegExp(`revoke all on function lectern\\.${fn}\\(uuid\\) from public, anon`));
      expect(sql).toMatch(new RegExp(`grant execute on function lectern\\.${fn}\\(uuid\\) to authenticated`));
    }
    expect(sql.match(/not lectern\.is_admin\(\)/g)!.length).toBeGreaterThanOrEqual(3);
    expect(sql.match(/tenant_id = v_tenant/g)!.length).toBe(2);
  });
  it("archiving removes access and refuses self-archive", () => {
    expect(sql).toMatch(/status = 'rejected'/);
    expect(sql).toMatch(/if p_id = v_uid then/);
  });
  it("restore clears the archive columns only", () => {
    const restore = sql.slice(sql.indexOf("function lectern.restore_profile"));
    expect(restore).toMatch(/set archived_at = null,\s+archived_by = null\s+where/);
    expect(restore.split("revoke all")[0]).not.toMatch(/status\s*=/);
  });
  it("guards direct writes of the archive columns", () => {
    expect(sql).toMatch(/only admins can archive or restore users/);
    expect(sql).toMatch(/new\.archived_at is distinct from old\.archived_at/);
  });
  it("never deletes rows or touches policies", () => {
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
    expect(sql).not.toMatch(/(create|drop|alter) policy/i);
  });
  it("rollback drops the RPCs and columns", () => {
    expect(down).toMatch(/drop function if exists lectern\.archive_profile/);
    expect(down).toMatch(/drop function if exists lectern\.restore_profile/);
    expect(down).toMatch(/drop column if exists archived_at/);
  });
});
