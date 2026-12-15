// Unit tests for page.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const row = { current: {} as Record<string, unknown> };

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("@/lib/auth", () => ({ requireStaff: async () => ({}) }));
vi.mock("@/lib/actions/applications", () => ({
  deleteApplication: vi.fn(),
  sendPaymentLinkEmail: vi.fn(),
  setApplicationStatus: vi.fn(),
}));
vi.mock("@/components/request-documents", () => ({ RequestDocuments: () => null }));
vi.mock("@/components/attach-document", () => ({ AttachDocument: () => null }));
vi.mock("@/components/confirm-button", () => ({ ConfirmButton: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: row.current }) }) }),
      }),
    }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  }),
}));

import Page from "./page";

async function render(over: Record<string, unknown>): Promise<string> {
  row.current = {
    id: "a1",
    user_id: "u1",
    status: "submitted",
    full_name: "Jane Doe",
    email: "jane@example.com",
    education_level: null,
    submitted_at: "2026-12-03T00:00:00Z",
    decided_at: null,
    answers: {},
    ...over,
  };
  const el = await Page({ params: Promise.resolve({ id: "a1" }) });
  return renderToStaticMarkup(el);
}

describe("admin application review", () => {
  it("renders an application with empty answers", async () => {
    const html = await render({});
    expect(html).toContain("Jane Doe");
    expect(html).toContain("Not provided");
    expect(html).not.toContain("Removed questions (older application)");
  });

  it("renders null answers without crashing", async () => {
    expect(await render({ answers: null })).toContain("Jane Doe");
  });

  it("shows legacy emergency contact answers read-only", async () => {
    const html = await render({ answers: { emergencyName: "Sam Doe", emergencyPhone: "5550100000" } });
    expect(html).toContain("Sam Doe");
    expect(html).toContain("5550100000");
  });

  it("shows legacy reference answers read-only", async () => {
    const html = await render({
      answers: { pastoralRefName: "Pastor Bob", personalRefEmail: "friend@example.com" },
    });
    expect(html).toContain("Removed questions (older application)");
    expect(html).toContain("Pastor Bob");
    expect(html).toContain("friend@example.com");
  });
});
