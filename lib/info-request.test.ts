// Unit tests for info request.
import { describe, expect, it } from "vitest";
import { infoRequestSchema } from "./info-request";
import { buildMetaPayload, contactEventId } from "./meta-capi-payload";

const ok = { fullName: " Jane Doe ", email: " Jane@Example.com ", phone: "", consent: true };

describe("infoRequestSchema", () => {
  it("trims, lowercases the email and turns a blank phone into null", () => {
    const r = infoRequestSchema.parse(ok);
    expect(r).toEqual({ fullName: "Jane Doe", email: "jane@example.com", phone: null, consent: true });
  });

  it("keeps a real phone number", () => {
    expect(infoRequestSchema.parse({ ...ok, phone: "(555) 010-0123" }).phone).toBe("(555) 010-0123");
  });

  it("rejects a too-short phone but not an empty one", () => {
    expect(infoRequestSchema.safeParse({ ...ok, phone: "555" }).success).toBe(false);
    expect(infoRequestSchema.safeParse({ ...ok, phone: "  " }).success).toBe(true);
  });

  it("requires a name, a valid email and consent", () => {
    expect(infoRequestSchema.safeParse({ ...ok, fullName: "J" }).success).toBe(false);
    expect(infoRequestSchema.safeParse({ ...ok, email: "nope" }).success).toBe(false);
    const noConsent = infoRequestSchema.safeParse({ ...ok, consent: false });
    expect(noConsent.success).toBe(false);
  });
});

describe("Contact event", () => {
  it("builds a Contact payload with the shared event id and no value", () => {
    const id = contactEventId("11111111-2222-3333-4444-555555555555");
    expect(id).toBe("info-11111111-2222-3333-4444-555555555555");
    const p = buildMetaPayload(
      { eventName: "Contact", eventId: id, eventSourceUrl: "https://x/", email: "a@b.com" },
      {},
      1
    ) as { data: Record<string, unknown>[] };
    expect(p.data[0].event_name).toBe("Contact");
    expect(p.data[0].event_id).toBe(id);
    expect(p.data[0].custom_data).toBeUndefined();
  });
});

describe("quick-start contact notice", () => {
  it("shows the contact notice and has no consent checkbox (sending the form is the agreement)", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../components/quick-apply.tsx", import.meta.url), "utf8");
    expect(src).toContain("QUICK_START_CONTACT_NOTICE");
    expect(src).not.toMatch(/name="consent"/);
  });
});
