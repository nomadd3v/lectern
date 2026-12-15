import { beforeEach, describe, expect, it, vi } from "vitest";

// Application is all-optional: only name, email, the
// agreements and the signature are needed to submit.
const state = { updates: [] as Record<string, unknown>[] };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/lib/rate-limit", () => ({ clientIp: () => "1.1.1.1", rateLimit: async () => true }));
vi.mock("@/lib/tenant", () => ({ getTenant: async () => ({ id: "t1", slug: "main" }) }));
vi.mock("@/lib/auth", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/meta-capi", () => ({ SITE_URL: "https://x.test", sendMetaEvent: vi.fn() }));
vi.mock("@/lib/email", () => ({
  sendApplicationReceived: vi.fn(),
  sendApplicationAccepted: vi.fn(),
  sendApplicationRejected: vi.fn(),
  sendNewApplicationToAdmins: vi.fn(),
  sendPaymentLink: vi.fn(),
  sendDocumentsNeeded: vi.fn(),
  sendFinishApplication: vi.fn(),
  sendNewLeadToAdmins: vi.fn(),
}));
vi.mock("@/lib/supabase/service", () => ({ serviceConfigured: () => false, createServiceClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: null }) }) }),
      }),
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: "app1" }, error: null }) }) }),
      update: (row: Record<string, unknown>) => {
        state.updates.push(row);
        return { eq: async () => ({ error: null }) };
      },
    }),
  }),
}));

import { submitApplication, type ApplicationInput } from "./applications";

const allAgreements = {
  commitment: true,
  statementOfFaith: true,
  certify: true,
  admissionsDecision: true,
  noGuarantee: true,
  tuitionTerms: true,
} as const;

const REQ = { dob: "1990-01-01", address: "1 Main", city: "Anytown", state: "SC", zip: "00000", phone: "5550101212", enrollmentType: "Audit" };

const minimal = {
  fullName: "Jane Doe",
  email: "jane@example.com",
  signatureName: "Jane Doe",
  agreements: allAgreements,
  answers: { ...REQ },
} as unknown as ApplicationInput;

async function submit(input: ApplicationInput): Promise<{ redirect?: string; error?: string }> {
  try {
    return ((await submitApplication(input)) ?? {}) as { error?: string };
  } catch (e) {
    return { redirect: (e as { url?: string }).url };
  }
}

describe("submitApplication with everything optional", () => {
  beforeEach(() => {
    state.updates = [];
  });

  it("submits with only the required set", async () => {
    const res = await submit(minimal);
    expect(res.error).toBeUndefined();
    expect(res.redirect).toMatch(/^\/apply\?submitted=1/);
    const final = state.updates.find((u) => u.status === "submitted");
    expect(final).toBeTruthy();
    expect(final?.education_level).toBeNull();
  });

  it("rejects when any required questionnaire answer is missing", async () => {
    for (const k of Object.keys(REQ)) {
      const answers = { ...REQ, [k]: "" };
      const res = await submit({ ...minimal, answers } as unknown as ApplicationInput);
      expect(res.error, k).toBeTruthy();
      expect(res.redirect).toBeUndefined();
    }
  });

  it("treats an empty education level select as not provided", async () => {
    const res = await submit({ ...minimal, educationLevel: "" } as unknown as ApplicationInput);
    expect(res.error).toBeUndefined();
  });

  it("still requires the signature, the agreements, the email and the name", async () => {
    expect((await submit({ ...minimal, signatureName: "" })).error).toBeTruthy();
    expect(
      (await submit({ ...minimal, agreements: { ...allAgreements, certify: false } } as unknown as ApplicationInput)).error
    ).toBeTruthy();
    expect((await submit({ ...minimal, email: "" })).error).toBeTruthy();
    expect((await submit({ ...minimal, fullName: "" })).error).toBeTruthy();
  });
});
