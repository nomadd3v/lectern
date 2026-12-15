// Unit tests for users view.
import { describe, expect, it } from "vitest";
import { isArchivedView, splitUsers } from "./users-view";

const u = (id: string, role: string, status: string, archived_at: string | null = null) => ({
  id,
  role,
  status,
  archived_at,
});
const rows = [
  u("p", "student", "pending"),
  u("a", "student", "approved"),
  u("r", "student", "rejected"),
  u("x", "student", "rejected", "2026-12-01"),
  u("i", "instructor", "approved"),
  u("ix", "instructor", "rejected", "2026-12-01"),
];

describe("splitUsers", () => {
  it("hides archived people from pending and members for admins", () => {
    const v = splitUsers(rows, true);
    expect(v.pending.map((r) => r.id)).toEqual(["p"]);
    expect(v.rest.map((r) => r.id)).toEqual(["a", "r", "i"]);
    expect(v.archived.map((r) => r.id)).toEqual(["x", "ix"]);
  });
  it("shows instructors students only and never the archived list", () => {
    const v = splitUsers(rows, false);
    expect(v.pending.map((r) => r.id)).toEqual(["p"]);
    expect(v.rest.map((r) => r.id)).toEqual(["a", "r"]);
    expect(v.archived).toEqual([]);
  });
  it("keeps the Rejected status for live rows", () => {
    expect(splitUsers(rows, true).rest.some((r) => r.status === "rejected")).toBe(true);
  });
});

describe("isArchivedView", () => {
  it("only matches view=archived", () => {
    expect(isArchivedView("archived")).toBe(true);
    expect(isArchivedView(undefined)).toBe(false);
    expect(isArchivedView(["archived"])).toBe(false);
    expect(isArchivedView("x")).toBe(false);
  });
});
