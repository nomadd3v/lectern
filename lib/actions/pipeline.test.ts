// Unit tests for pipeline.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PipelineRow } from "@/lib/pipeline";

const state = {
  admin: true,
  rows: [] as Partial<PipelineRow>[],
  eventsReady: true,
  allowRate: true,
  insertError: null as null | { message: string },
  calls: { generateLink: 0, mail: [] as unknown[][], inserts: [] as Record<string, unknown>[], rate: [] as string[] },
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireAdmin: async () => {
    if (!state.admin) throw new Error("NEXT_REDIRECT");
    return { id: "admin-1", role: "admin" };
  },
}));
vi.mock("@/lib/tenant", () => ({ requireTenant: async () => ({ id: "t1", slug: "main" }) }));
vi.mock("@/lib/meta-capi", () => ({ SITE_URL: "https://x.test" }));
vi.mock("@/lib/pipeline-data", () => ({
  loadPipeline: async () => {
    if (!state.admin) throw new Error("NEXT_REDIRECT");
    return { rows: state.rows, eventsReady: state.eventsReady };
  },
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: async (k: string) => {
    state.calls.rate.push(k);
    return state.allowRate;
  },
}));
vi.mock("@/lib/email", () => ({
  sendFinishApplication: async (...a: unknown[]) => void state.calls.mail.push(a),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        state.calls.inserts.push({ table, ...row });
        return { error: state.insertError };
      },
    }),
  }),
}));
vi.mock("@/lib/supabase/service", () => ({
  serviceConfigured: () => true,
  createServiceClient: () => ({
    auth: { admin: { generateLink: async () => { state.calls.generateLink++; return { data: { properties: { hashed_token: "H" } }, error: null }; } } },
  }),
}));

import { archiveLead, logContact, restoreLead, sendApplyLink } from "./pipeline";

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const row = (over: Partial<PipelineRow>): Partial<PipelineRow> => ({
  email: "a@x.test", name: "Ann Lee", stage: "started", profileId: "p1", internal: false,
  emails: { finishReminderAt: null, drip: { 1: null, 2: null, 3: null }, announcementAt: null, unsubscribed: false },
  ...over,
});

beforeEach(() => {
  state.admin = true; state.rows = []; state.eventsReady = true; state.allowRate = true; state.insertError = null;
  state.calls = { generateLink: 0, mail: [], inserts: [], rate: [] };
});

describe("non-admins are rejected", () => {
  it("every action", async () => {
    state.admin = false;
    await expect(logContact(null, fd({ email: "a@x.test", channel: "call" }))).rejects.toThrow();
    await expect(sendApplyLink(null, fd({ email: "a@x.test" }))).rejects.toThrow();
    await expect(archiveLead(fd({ email: "a@x.test" }))).rejects.toThrow();
    await expect(restoreLead(fd({ email: "a@x.test" }))).rejects.toThrow();
    expect(state.calls.inserts).toHaveLength(0);
    expect(state.calls.generateLink).toBe(0);
  });
});

describe("logContact", () => {
  it("logs a contacted event, lower-casing the email", async () => {
    const r = await logContact(null, fd({ email: " A@X.test ", channel: "call", note: "left voicemail" }));
    expect(r).toEqual({ ok: "Saved" });
    expect(state.calls.inserts[0]).toMatchObject({
      table: "pipeline_events", tenant_id: "t1", created_by: "admin-1", email: "a@x.test", kind: "contacted", channel: "call", note: "left voicemail",
    });
  });
  it("rejects bad input", async () => {
    expect(await logContact(null, fd({ email: "nope", channel: "call" }))).toHaveProperty("error");
    expect(await logContact(null, fd({ email: "a@x.test", channel: "pigeon" }))).toHaveProperty("error");
    expect(await logContact(null, fd({ email: "a@x.test", channel: "call", note: "x".repeat(501) }))).toHaveProperty("error");
    expect(await logContact(null, fd({ email: "a@x.test", channel: "call", occurredOn: "2999-01-01" }))).toEqual({ error: "The date cannot be in the future" });
    expect(state.calls.inserts).toHaveLength(0);
  });
  it("reports a failed insert", async () => {
    state.insertError = { message: "boom" };
    expect(await logContact(null, fd({ email: "a@x.test", channel: "text" }))).toEqual({ error: "Could not save that. Try again." });
  });
});

describe("sendApplyLink", () => {
  it("refuses an info-only lead, without minting a link", async () => {
    state.rows = [row({ stage: "asked", profileId: null })];
    expect(await sendApplyLink(null, fd({ email: "a@x.test" }))).toHaveProperty("error");
    expect(state.calls.generateLink).toBe(0);
    expect(state.calls.mail).toHaveLength(0);
  });
  it("refuses an unsubscribed address", async () => {
    state.rows = [row({ emails: { finishReminderAt: null, drip: { 1: null, 2: null, 3: null }, announcementAt: null, unsubscribed: true } })];
    expect(await sendApplyLink(null, fd({ email: "a@x.test" }))).toHaveProperty("error");
    expect(state.calls.generateLink).toBe(0);
  });
  it("refuses an internal address", async () => {
    state.rows = [row({ internal: true })];
    expect(await sendApplyLink(null, fd({ email: "a@x.test" }))).toHaveProperty("error");
    expect(state.calls.generateLink).toBe(0);
  });
  it("refuses when the log table is missing, and when rate limited", async () => {
    state.rows = [row({})]; state.eventsReady = false;
    expect(await sendApplyLink(null, fd({ email: "a@x.test" }))).toHaveProperty("error");
    state.eventsReady = true; state.allowRate = false;
    expect(await sendApplyLink(null, fd({ email: "a@x.test" }))).toHaveProperty("error");
    expect(state.calls.generateLink).toBe(0);
    expect(state.calls.mail).toHaveLength(0);
  });
  it("on success mails once and logs one apply_link_sent event", async () => {
    state.rows = [row({})];
    expect(await sendApplyLink(null, fd({ email: "A@x.test" }))).toEqual({ ok: "Apply link sent" });
    expect(state.calls.generateLink).toBe(1);
    expect(state.calls.mail).toHaveLength(1);
    expect(state.calls.mail[0][0]).toBe("a@x.test");
    expect(state.calls.mail[0][1]).toBe("Ann");
    expect(state.calls.rate).toEqual(["pipeline:applylink:a@x.test"]);
    expect(state.calls.inserts).toHaveLength(1);
    expect(state.calls.inserts[0]).toMatchObject({ kind: "apply_link_sent", channel: "email", email: "a@x.test" });
  });
});

describe("archiveLead / restoreLead", () => {
  it("refuses an email that has a profile", async () => {
    state.rows = [row({ stage: "asked", profileId: "p1" })];
    await expect(archiveLead(fd({ email: "a@x.test" }))).rejects.toThrow(/Users/);
    expect(state.calls.inserts).toHaveLength(0);
  });
  it("archives and restores an info-only lead", async () => {
    state.rows = [row({ stage: "asked", profileId: null })];
    await archiveLead(fd({ email: "a@x.test" }));
    state.rows = [row({ stage: "archived", profileId: null })];
    await restoreLead(fd({ email: "a@x.test" }));
    expect(state.calls.inserts.map((i) => i.kind)).toEqual(["lead_archived", "lead_restored"]);
  });
  it("refuses a no-op", async () => {
    state.rows = [row({ stage: "asked", profileId: null })];
    await expect(restoreLead(fd({ email: "a@x.test" }))).rejects.toThrow();
    state.rows = [row({ stage: "archived", profileId: null })];
    await expect(archiveLead(fd({ email: "a@x.test" }))).rejects.toThrow();
  });
});
