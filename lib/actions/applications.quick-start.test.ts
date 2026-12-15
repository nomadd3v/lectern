import { beforeEach, describe, expect, it, vi } from "vitest";

// ── mocks ────────────────────────────────────────────────────────────────────
const state = {
  createUserError: null as null | { message: string; code?: string; status?: number },
  allowRate: true,
  calls: { generateLink: 0, finish: [] as unknown[][], leads: [] as unknown[][], verifyOtp: 0, signInWithOtp: [] as unknown[], insert: [] as unknown[], update: [] as unknown[], rate: [] as string[] },
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9", origin: "https://evil.test" }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  rateLimit: async (key: string) => {
    state.calls.rate.push(key);
    return state.allowRate;
  },
}));
vi.mock("@/lib/tenant", () => ({ getTenant: async () => ({ id: "t1", slug: "main" }) }));
vi.mock("@/lib/auth", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/meta-capi", () => ({ SITE_URL: "https://x.test", sendMetaEvent: vi.fn() }));
vi.mock("@/lib/email", () => ({
  sendApplicationReceived: vi.fn(), sendApplicationAccepted: vi.fn(), sendApplicationRejected: vi.fn(),
  sendNewApplicationToAdmins: vi.fn(), sendPaymentLink: vi.fn(), sendDocumentsNeeded: vi.fn(),
  sendFinishApplication: async (...a: unknown[]) => { state.calls.finish.push(a); }, sendNewLeadToAdmins: async (...a: unknown[]) => { state.calls.leads.push(a); },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: async () => { state.calls.verifyOtp++; return { error: null }; },
      signInWithOtp: async (a: unknown) => { state.calls.signInWithOtp.push(a); return { error: null }; },
    },
  }),
}));
vi.mock("@/lib/supabase/service", () => ({
  serviceConfigured: () => true,
  createServiceClient: () => ({
    auth: {
      admin: {
        createUser: async () =>
          state.createUserError ? { data: null, error: state.createUserError } : { data: { user: { id: "new-user" } }, error: null },
        // The old flow used these; the new one must not.
        generateLink: async () => { state.calls.generateLink++; return { data: { properties: { hashed_token: "HASH" } }, error: null }; },
      },
    },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ in: () => ({ eq: async () => ({ data: [] }) }) }) }),
      insert: (row: unknown) => {
        state.calls.insert.push({ table, row });
        return { select: () => ({ single: async () => ({ data: { id: "app1" }, error: null }) }) };
      },
      update: (row: unknown) => {
        state.calls.update.push({ table, row });
        return { eq: () => ({ is: async () => ({}) }) };
      },
    }),
  }),
}));

import { quickStartApplication } from "./applications";

function form(email: string, consent = false) {
  const f = new FormData();
  f.set("firstName", "Eve"); f.set("lastName", "Mallory"); f.set("email", email);
  f.set("phone", "555-010-0100"); f.set("startTerm", "unsure");
  if (consent) f.set("consent", "on");
  return f;
}
async function run(email: string) {
  try {
    return { result: await quickStartApplication(null, form(email)), url: null as string | null };
  } catch (e) {
    return { result: null, url: (e as { url?: string }).url ?? String(e) };
  }
}

beforeEach(() => {
  state.createUserError = null; state.allowRate = true;
  state.calls = { generateLink: 0, finish: [], leads: [], verifyOtp: 0, signInWithOtp: [], insert: [], update: [], rate: [] };
});

describe("quickStartApplication start choice", () => {
  const startTermOf = () => (state.calls.leads[0][1] as { startTerm: string }).startTerm;
  async function runWith(term: string) {
    const f = form("new@example.com");
    f.set("startTerm", term);
    try { await quickStartApplication(null, f); } catch { /* redirect */ }
  }
  it.each(["asap", "next-month", "unsure"])("accepts %s", async (t) => {
    await runWith(t);
    expect(startTermOf()).toBe(t);
  });
  it.each(["2026-11-16", "2027-02-15", "bogus"])("falls back to unsure for %s", async (t) => {
    await runWith(t);
    expect(startTermOf()).toBe("unsure");
  });
});

describe("quickStartApplication contact consent (weekly follow-up emails)", () => {
  const answers = () => (state.calls.insert[0] as { row: { answers: Record<string, unknown> } }).row.answers;
  it("contactConsentAt is stored on the draft's answers", async () => {
    try { await quickStartApplication(null, form("yes@example.com", true)); } catch { /* redirect */ }
    expect(typeof answers().contactConsentAt).toBe("string");
    expect(Number.isNaN(Date.parse(answers().contactConsentAt as string))).toBe(false);
  });
  it("no checkbox needed: sending the form is the agreement, so it is stored either way", async () => {
    const { url } = await run("no@example.com");
    expect(url).toBe("/apply?started=1");
    expect(typeof answers().contactConsentAt).toBe("string");
    expect(state.calls.insert).toHaveLength(1);
  });
});

describe("quickStartApplication", () => {
  it("(a) unused email: browser is never signed in; link is emailed instead", async () => {
    const { url } = await run("new@example.com");
    expect(url).toBe("/apply?started=1");
    expect(state.calls.verifyOtp).toBe(0);
    expect(state.calls.signInWithOtp).toHaveLength(0); // no PKCE link: verifier would sit in this browser
    expect(state.calls.insert).toHaveLength(1); // lead saved on the NEW account's draft
    // token_hash link on the FIXED site origin (never the request Origin header)
    const link = state.calls.finish[0][2] as string;
    expect(link).toMatch(/^https:\/\/x\.test\/auth\/confirm\?token_hash=HASH&type=magiclink/);
  });

  it("(b) over the limit: refused before any account or email work", async () => {
    state.allowRate = false;
    const { result, url } = await run("new@example.com");
    expect(url).toBeNull();
    expect(result?.error).toMatch(/too many/i);
    expect(state.calls.insert).toHaveLength(0);
    expect(state.calls.signInWithOtp).toHaveLength(0);
    expect(state.calls.rate.some((k) => k.startsWith("quick:ip:"))).toBe(true);
  });

  it("(c) existing account: its draft/profile is never written and no session is made", async () => {
    state.createUserError = { message: "A user with this email address has already been registered", code: "email_exists", status: 422 };
    const { url } = await run("victim@example.com");
    expect(url).toBe("/apply?started=1&existing=1"); // plain "check your email" screen (ADR-024 update)
    expect(state.calls.insert).toHaveLength(0);
    expect(state.calls.update).toHaveLength(0);
    expect(state.calls.verifyOtp).toBe(0);
    expect(state.calls.finish).toHaveLength(1); // owner gets the sign-in link
    expect(state.calls.leads).toHaveLength(1); // staff still hear about the returning applicant
    expect((state.calls.leads[0][1] as { applicationId: unknown }).applicationId).toBeNull();
  });

  it("(d) a transient createUser failure is an error, not a silent thank-you", async () => {
    state.createUserError = { message: "upstream timeout", status: 500 };
    const { result, url } = await run("new@example.com");
    expect(url).toBeNull();
    expect(result?.error).toBeTruthy();
    expect(state.calls.insert).toHaveLength(0);
    expect(state.calls.finish).toHaveLength(0);
  });

  it("(e) a hostile Origin header never ends up in the emailed link", async () => {
    await run("new@example.com");
    expect(state.calls.finish[0][2] as string).not.toMatch(/evil/);
  });
});
