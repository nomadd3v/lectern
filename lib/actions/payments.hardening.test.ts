// Unit tests for payments hardening.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  insertError: null as { code: string; message: string } | null,
  paymentRow: null as Record<string, unknown> | null,
  enrollment: { id: "e1", tier: null, courses: { billing_enabled: true, starts_on: null, deleted_at: null } } as Record<string, unknown> | null,
  updateRows: [{ id: "p1" }] as unknown[],
  updates: [] as { patch: unknown; eqs: [string, unknown][] }[],
  createCharge: vi.fn(),
  voidCharge: vi.fn(),
  refundCharge: vi.fn(),
}));

function chain(table: string) {
  const eqs: [string, unknown][] = [];
  let patch: unknown = null;
  const q: Record<string, unknown> = {
    insert: () => q,
    update: (p: unknown) => {
      patch = p;
      return q;
    },
    select: () => q,
    in: () => q,
    is: () => q,
    limit: async () => ({ data: [], error: null }),
    eq: (c: string, v: unknown) => {
      eqs.push([c, v]);
      return q;
    },
    single: async () =>
      state.insertError
        ? { data: null, error: state.insertError }
        : { data: { id: "p1" }, error: null },
    maybeSingle: async () => ({ data: table === "enrollments" ? state.enrollment : state.paymentRow, error: null }),
    then: (res: (v: unknown) => unknown) => {
      state.updates.push({ patch, eqs });
      return Promise.resolve({ data: state.updateRows, error: null }).then(res);
    },
  };
  return q;
}

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: chain }),
}));
vi.mock("@/lib/supabase/service", () => ({
  serviceConfigured: () => true,
  createServiceClient: () => ({ from: chain }),
}));
vi.mock("@/lib/auth", () => ({
  requireAdmin: async () => ({ id: "admin" }),
  requireApproved: async () => ({ id: "stu" }),
}));
vi.mock("@/lib/student-billing", () => ({
  getStudentBilling: async () => ({ classification: "standard" }),
}));
vi.mock("@/lib/meta-capi", () => ({ SITE_URL: "https://x", sendMetaEvent: vi.fn() }));
vi.mock("@/lib/payarc", () => ({
  payarcConfigured: () => true,
  AvsBlockedError: class extends Error {},
  createCharge: (...a: unknown[]) => state.createCharge(...a),
  voidCharge: (...a: unknown[]) => state.voidCharge(...a),
  refundCharge: (...a: unknown[]) => state.refundCharge(...a),
}));

import { reversePayment, startCoursePayment } from "./payments";

beforeEach(() => {
  // Live is open for the existing Live-path tests; the gate has its own describe below.
  process.env.LIVE_OPENS_AT = "2020-01-01";
  state.enrollment = { id: "e1", tier: null, courses: { billing_enabled: true, starts_on: null, deleted_at: null } };
  state.insertError = null;
  state.updateRows = [{ id: "p1" }];
  state.updates = [];
  state.createCharge.mockReset();
  state.voidCharge.mockReset().mockResolvedValue(undefined);
  state.refundCharge.mockReset();
  state.paymentRow = {
    id: "p1",
    status: "paid",
    payarc_charge_id: "ch_1",
    amount_cents: 7500,
  };
});

describe("charge race", () => {
  it("a lost insert race (23505) never reaches the processor", async () => {
    state.insertError = { code: "23505", message: "duplicate key" };
    state.updateRows = []; // no existing payment rows for this student/course
    const r = await startCoursePayment({
      token: "tok",
      courseId: "3f2b1c4e-5d6a-4b7c-8d9e-0a1b2c3d4e5f",
      tier: "live",
      plan: "instalment",
      termsAccepted: true,
    });
    expect(r.ok).toBe(false);
    expect(state.createCharge).not.toHaveBeenCalled();
    expect(r).toMatchObject({ message: expect.stringMatching(/already being processed/) });
  });
});

describe("Live opens March 2027", () => {
  const input = {
    token: "tok",
    courseId: "3f2b1c4e-5d6a-4b7c-8d9e-0a1b2c3d4e5f",
    tier: "live",
    plan: "full",
    termsAccepted: true,
  };
  it("refuses a new Live purchase before it opens and never charges", async () => {
    process.env.LIVE_OPENS_AT = "2099-01-01";
    state.updateRows = [];
    const r = await startCoursePayment(input);
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/begin in March 2027/) });
    expect(state.createCharge).not.toHaveBeenCalled();
  });
});

describe("Live mid-course cut-off", () => {
  const input = {
    token: "tok",
    courseId: "3f2b1c4e-5d6a-4b7c-8d9e-0a1b2c3d4e5f",
    tier: "live",
    plan: "instalment",
    termsAccepted: true,
  };
  it("refuses a first Live payment after week 6 and never charges", async () => {
    state.updateRows = [];
    state.enrollment = { id: "e1", tier: null, courses: { billing_enabled: true, starts_on: "2020-01-06", deleted_at: null } };
    const r = await startCoursePayment(input);
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/Joining this Live course closed/) });
    expect(state.createCharge).not.toHaveBeenCalled();
  });
  it("refuses an unbilled course", async () => {
    state.updateRows = [];
    state.enrollment = { id: "e1", tier: null, courses: { billing_enabled: false, starts_on: null, deleted_at: null } };
    const r = await startCoursePayment(input);
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/no online course fee/) });
  });
  it("rejects a tier or plan outside the sheet", async () => {
    const r = await startCoursePayment({ ...input, tier: "audit" });
    expect(r.ok).toBe(false);
  });
});

describe("reversePayment", () => {
  it("only reverses a paid row", async () => {
    state.paymentRow = { id: "p1", status: "pending", payarc_charge_id: "ch_1", amount_cents: 1 };
    const r = await reversePayment("p1");
    expect(r.ok).toBe(false);
    expect(state.voidCharge).not.toHaveBeenCalled();
  });
  it("records the refund with a status=paid condition and reports success", async () => {
    const r = await reversePayment("p1");
    expect(r).toEqual({ ok: true, via: "void" });
    const u = state.updates.find((x) => (x.patch as { status?: string })?.status === "refunded");
    expect(u?.eqs).toContainEqual(["status", "paid"]);
  });
  it("reports failure when the row write does not land", async () => {
    state.updateRows = [];
    const r = await reversePayment("p1");
    expect(r.ok).toBe(false);
    expect(r).toMatchObject({ message: expect.stringMatching(/could not be marked refunded/) });
  });
});
