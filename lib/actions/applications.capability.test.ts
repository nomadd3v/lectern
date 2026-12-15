import { beforeEach, describe, expect, it, vi } from "vitest";

// ADR-024: the quick-form continue capability. In-memory fake of the service-role
// client so the real guards in lib/actions/applications.ts run end to end.

type Row = Record<string, unknown>;
const db = {
  applications: [] as Row[],
  users: new Map<string, { id: string; email: string; email_confirmed_at: string | null; confirmed_at: string | null; last_sign_in_at: string | null }>(),
  profiles: [] as Row[],
};
const state = {
  tenant: { id: "t1", slug: "main" },
  jar: new Map<string, string>(),
  allowRate: true,
  rateKeys: [] as string[],
  createUserError: null as null | { message: string; code?: string },
  emails: { finish: 0, received: 0, leads: 0 },
  nextId: 1,
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9" }),
  cookies: async () => ({
    get: (n: string) => (state.jar.has(n) ? { value: state.jar.get(n) } : undefined),
    set: (n: string, v: string) => void state.jar.set(n, v),
    delete: (a: string | { name: string }) => void state.jar.delete(typeof a === "string" ? a : a.name),
  }),
}));
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  rateLimit: async (key: string) => {
    state.rateKeys.push(key);
    return state.allowRate;
  },
}));
vi.mock("@/lib/tenant", () => ({ getTenant: async () => state.tenant }));
vi.mock("@/lib/auth", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/meta-capi", () => ({ SITE_URL: "https://x.test", sendMetaEvent: vi.fn() }));
vi.mock("@/lib/email", () => ({
  sendApplicationReceived: async () => void state.emails.received++,
  sendApplicationAccepted: vi.fn(), sendApplicationRejected: vi.fn(),
  sendNewApplicationToAdmins: vi.fn(), sendPaymentLink: vi.fn(),
  sendDocumentsNeeded: async () => void state.emails.received++,
  sendFinishApplication: async () => void state.emails.finish++,
  sendNewLeadToAdmins: async () => void state.emails.leads++,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));

function query(table: "applications" | "profiles") {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  const q = {
    select: () => q,
    update: (p: Row) => { patch = p; return q; },
    eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
    in: () => q,
    is: (k: string, v: unknown) => { filters.push((r) => (r[k] ?? null) === v); return q; },
    _rows: () => (db[table] as Row[]).filter((r) => filters.every((f) => f(r))),
    _run() {
      const rows = q._rows();
      if (patch) rows.forEach((r) => Object.assign(r, patch));
      return rows;
    },
    maybeSingle: async () => ({ data: q._rows()[0] ?? null, error: null }),
    single: async () => ({ data: q._rows()[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown) => res({ data: q._run().map((r) => ({ id: r.id })), error: null }),
  };
  return q;
}

vi.mock("@/lib/supabase/service", () => ({
  serviceConfigured: () => true,
  createServiceClient: () => ({
    auth: {
      admin: {
        createUser: async ({ email }: { email: string }) => {
          if (state.createUserError) return { data: null, error: state.createUserError };
          const id = `u-${state.nextId++}`;
          db.users.set(id, { id, email, email_confirmed_at: null, confirmed_at: null, last_sign_in_at: null });
          return { data: { user: { id } }, error: null };
        },
        getUserById: async (id: string) => {
          const u = db.users.get(id);
          return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: "nf" } };
        },
        generateLink: async () => ({ data: { properties: { hashed_token: "H" } }, error: null }),
      },
    },
    from: (table: "applications" | "profiles") => ({
      select: (...a: unknown[]) => { void a; return query(table).select(); },
      update: (p: Row) => query(table).update(p),
      insert: (row: Row) => {
        const r = { id: crypto.randomUUID(), deleted_at: null, ...row };
        db[table].push(r);
        return { select: () => ({ single: async () => ({ data: { id: r.id }, error: null }) }) };
      },
    }),
  }),
}));

import {
  quickStartApplication,
  saveApplicationDraftByCapability,
  submitApplicationByCapability,
} from "./applications";
import { CAPABILITY_ENDED_MESSAGE } from "@/lib/apply-capability-copy";
import { CAPABILITY_COOKIE, signCapability, CAPABILITY_TTL_SECONDS } from "@/lib/apply-capability";

const agreements = { commitment: true, statementOfFaith: true, certify: true, admissionsDecision: true, noGuarantee: true, tuitionTerms: true } as const;
const REQUIRED_ANSWERS = { dob: "1990-01-01", address: "1 Main", city: "Anytown", state: "SC", zip: "00000", phone: "555-010-0100", enrollmentType: "x" };
const submitInput = (over: Record<string, unknown> = {}) => ({
  fullName: "Eve Mallory", email: "x@example.com", educationLevel: "bachelor" as const,
  signatureName: "Eve Mallory", agreements: { ...agreements }, answers: { ...REQUIRED_ANSWERS, testimony: "hi" }, ...over,
});

function qform(email: string) {
  const f = new FormData();
  f.set("firstName", "Eve"); f.set("lastName", "Mallory"); f.set("email", email);
  f.set("phone", "555-010-0100"); f.set("startTerm", "unsure");
  return f;
}
async function quick(email: string) {
  try { await quickStartApplication(null, qform(email)); } catch (e) { return (e as { url?: string }).url; }
}
async function submit(input = submitInput()) {
  try { return { r: await submitApplicationByCapability(input), url: null as string | null }; }
  catch (e) { return { r: null, url: (e as { url?: string }).url ?? String(e) }; }
}
const appFor = (email: string) => db.applications.find((a) => a.email === email)!;
const confirmOwner = (appRow: Row) => { db.users.get(appRow.user_id as string)!.email_confirmed_at = "2026-12-03T00:00:00Z"; };

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-secret";
  db.applications.length = 0; db.users.clear(); db.profiles.length = 0;
  state.tenant = { id: "t1", slug: "main" };
  state.jar.clear(); state.allowRate = true; state.rateKeys = []; state.createUserError = null;
  state.emails = { finish: 0, received: 0, leads: 0 }; state.nextId = 1;
});

describe("new email", () => {
  it("gets a capability, the sign-in email still goes out, and it can autosave + submit its own draft", async () => {
    expect(await quick("new@example.com")).toBe("/apply?started=1");
    expect(state.jar.has(CAPABILITY_COOKIE)).toBe(true);
    expect(state.emails.finish).toBe(1);
    const app = appFor("new@example.com");

    expect(await saveApplicationDraftByCapability({ firstName: "Evelyn", answers: { testimony: "draft" }, email: "attacker@evil.test" })).toEqual({ ok: true });
    expect(app.full_name).toBe("Evelyn");
    expect((app.answers as Row).testimony).toBe("draft");
    expect((app.answers as Row).phone).toBe("555-010-0100"); // quick fields survive
    expect(app.email).toBe("new@example.com"); // email is not editable through the capability

    const { url } = await submit(submitInput({ email: "attacker@evil.test" }));
    expect(url).toMatch(/^\/apply\?submitted=1&eid=/);
    expect(app.status).toBe("submitted");
    expect(app.email).toBe("new@example.com");
    expect(state.emails.received).toBe(1);
    expect(state.jar.has(CAPABILITY_COOKIE)).toBe(false); // spent
  });

  it("submit enforces the same required answers as the signed-in path", async () => {
    await quick("new@example.com");
    const { dob: _dob, ...noDob } = REQUIRED_ANSWERS; void _dob;
    const missing = await submit(submitInput({ answers: noDob }));
    expect(missing.r?.error).toMatch(/Date of Birth/);
    expect(appFor("new@example.com").status).toBe("draft");
    expect(state.jar.has(CAPABILITY_COOKIE)).toBe(true); // not spent by a rejected submit
    // only the required set (no optional answers at all) goes through
    const ok = await submit(submitInput({ answers: { ...REQUIRED_ANSWERS } }));
    expect(ok.url).toMatch(/^\/apply\?submitted=1&eid=/);
    expect(appFor("new@example.com").status).toBe("submitted");
  });

  it("cannot upload: a diploma path is refused", async () => {
    await quick("new@example.com");
    const { r } = await submit(submitInput({ diplomaPath: "applications/x/d.pdf" }));
    expect(r?.error).toMatch(/sign-in link/);
    expect(appFor("new@example.com").status).toBe("draft");
  });
});

describe("existing account", () => {
  it("gets the check-your-email screen, no cookie, nothing written, and the sign-in email still goes out", async () => {
    await quick("new@example.com");
    state.jar.clear();
    state.emails.finish = 0;
    state.createUserError = { message: "A user with this email address has already been registered", code: "email_exists" };
    const before = JSON.stringify(db.applications);
    expect(await quick("new@example.com")).toBe("/apply?started=1&existing=1");
    expect(state.jar.has(CAPABILITY_COOKIE)).toBe(false);
    expect(JSON.stringify(db.applications)).toBe(before);
    expect(db.applications).toHaveLength(1);
    expect(state.emails.finish).toBe(1);
    // with no cookie, the capability actions refuse: ended, nothing written
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "overwrite" } })).toEqual({ ok: false, ended: true });
    expect((await submit()).r?.error).toBe(CAPABILITY_ENDED_MESSAGE);
    expect(JSON.stringify(db.applications)).toBe(before);
  });
});

describe("capability scope", () => {
  it("a capability for application A cannot touch application B", async () => {
    await quick("a@example.com");
    const capA = state.jar.get(CAPABILITY_COOKIE)!;
    state.jar.clear();
    await quick("b@example.com");
    state.jar.set(CAPABILITY_COOKIE, capA);
    await saveApplicationDraftByCapability({ answers: { testimony: "A-only" } });
    expect((appFor("a@example.com").answers as Row).testimony).toBe("A-only");
    expect((appFor("b@example.com").answers as Row).testimony).toBeUndefined();
    await submit();
    expect(appFor("a@example.com").status).toBe("submitted");
    expect(appFor("b@example.com").status).toBe("draft");
  });

  it("a capability minted for tenant t1 does nothing on another tenant, and a row of another tenant is unreachable", async () => {
    await quick("a@example.com");
    state.tenant = { id: "t2", slug: "other" };
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "x" } })).toEqual({ ok: false, ended: true });
    expect((await submit()).r?.error).toBe(CAPABILITY_ENDED_MESSAGE);
    expect((appFor("a@example.com").answers as Row).testimony).toBeUndefined();
    // forged-correctly-signed token naming t2 but an application that lives in t1: tenant_id predicate stops it
    const forged = signCapability({ a: appFor("a@example.com").id as string, t: "t2", f: "", l: "", e: "", p: "" });
    state.jar.set(CAPABILITY_COOKIE, forged);
    await saveApplicationDraftByCapability({ answers: { testimony: "y" } });
    expect((appFor("a@example.com").answers as Row).testimony).toBeUndefined();
  });
});

describe("capability dies", () => {
  it("once the real owner confirms the email (opens the link)", async () => {
    await quick("a@example.com");
    confirmOwner(appFor("a@example.com"));
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "stranger" } })).toEqual({ ok: false, ended: true });
    expect((appFor("a@example.com").answers as Row).testimony).toBeUndefined();
    expect((await submit()).r?.error).toBe(CAPABILITY_ENDED_MESSAGE);
    expect(appFor("a@example.com").status).toBe("draft");
  });

  it("once the account has a sign-in", async () => {
    await quick("a@example.com");
    db.users.get(appFor("a@example.com").user_id as string)!.last_sign_in_at = "2026-12-03T00:00:00Z";
    await saveApplicationDraftByCapability({ answers: { testimony: "stranger" } });
    expect((appFor("a@example.com").answers as Row).testimony).toBeUndefined();
  });

  it("once the application is no longer a draft", async () => {
    await quick("a@example.com");
    appFor("a@example.com").status = "submitted";
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "late" } })).toEqual({ ok: false, ended: true });
    expect((appFor("a@example.com").answers as Row).testimony).toBeUndefined();
    expect((await submit()).r?.error).toBe(CAPABILITY_ENDED_MESSAGE);
    expect(appFor("a@example.com").status).toBe("submitted");
    expect(state.emails.received).toBe(0);
  });

  it("once soft-deleted", async () => {
    await quick("a@example.com");
    appFor("a@example.com").deleted_at = "2026-12-03T00:00:00Z";
    await saveApplicationDraftByCapability({ answers: { testimony: "late" } });
    expect((appFor("a@example.com").answers as Row).testimony).toBeUndefined();
  });

  it("after expiry", async () => {
    await quick("a@example.com");
    const app = appFor("a@example.com");
    const old = signCapability({ a: app.id as string, t: "t1", f: "", l: "", e: "", p: "" }, Date.now() - (CAPABILITY_TTL_SECONDS + 5) * 1000);
    state.jar.set(CAPABILITY_COOKIE, old);
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "late" } })).toEqual({ ok: false, ended: true });
    expect((await submit()).r?.error).toBe(CAPABILITY_ENDED_MESSAGE);
    expect((app.answers as Row).testimony).toBeUndefined();
  });
});

describe("tampered or missing cookie", () => {
  it("is rejected", async () => {
    await quick("a@example.com");
    const good = state.jar.get(CAPABILITY_COOKIE)!;
    const app = appFor("a@example.com");

    state.jar.delete(CAPABILITY_COOKIE);
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "m" } })).toEqual({ ok: false, ended: true });

    // payload swapped to another application id, signature kept
    const [, sig] = good.split(".");
    const forgedBody = Buffer.from(JSON.stringify({ a: app.id, t: "t1", x: 9999999999, f: "", l: "", e: "", p: "" })).toString("base64url");
    state.jar.set(CAPABILITY_COOKIE, `${forgedBody}.${sig}`);
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "t" } })).toEqual({ ok: false, ended: true });

    state.jar.set(CAPABILITY_COOKIE, "garbage");
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "g" } })).toEqual({ ok: false, ended: true });

    // signed with a different secret
    process.env.SUPABASE_SERVICE_ROLE_KEY = "other";
    const other = signCapability({ a: app.id as string, t: "t1", f: "", l: "", e: "", p: "" });
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-secret";
    state.jar.set(CAPABILITY_COOKIE, other);
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "s" } })).toEqual({ ok: false, ended: true });
    expect((app.answers as Row).testimony).toBeUndefined();
  });
});

describe("rate limits", () => {
  it("quick start still enforces per-IP / per-email / per-tenant limits and creates nothing when refused", async () => {
    state.allowRate = false;
    const f = qform("a@example.com");
    const res = await quickStartApplication(null, f);
    expect(res?.error).toMatch(/Too many/);
    expect(state.rateKeys.some((k) => k.startsWith("quick:ip:"))).toBe(true);
    expect(db.applications).toHaveLength(0);
    expect(state.jar.has(CAPABILITY_COOKIE)).toBe(false);
  });

  it("capability writes are rate limited too", async () => {
    await quick("a@example.com");
    state.allowRate = false;
    expect(await saveApplicationDraftByCapability({ answers: { testimony: "z" } })).toEqual({ ok: false });
    expect((await submit()).r?.error).toMatch(/Too many/);
    expect((appFor("a@example.com").answers as Row).testimony).toBeUndefined();
    expect(appFor("a@example.com").status).toBe("draft");
  });
});

describe("honeypot", () => {
  it("still short-circuits with no account, no cookie", async () => {
    const f = qform("a@example.com"); f.set("website", "http://spam");
    try { await quickStartApplication(null, f); } catch (e) { expect((e as { url?: string }).url).toBe("/apply?started=1"); }
    expect(db.users.size).toBe(0);
    expect(state.jar.has(CAPABILITY_COOKIE)).toBe(false);
  });
});
