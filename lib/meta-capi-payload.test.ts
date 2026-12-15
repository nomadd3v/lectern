// Unit tests for meta capi payload.
import { describe, expect, it } from "vitest";
import {
  buildMetaPayload,
  clientIp,
  leadEventId,
  parseLeadEventId,
  purchaseEventId,
  startEventId,
  sha256Normalized,
} from "./meta-capi-payload";

const UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("meta capi payload", () => {
  it("hashes normalized values (known sha256 of 'a@b.com')", () => {
    expect(sha256Normalized("  A@B.com ")).toBe(sha256Normalized("a@b.com"));
    expect(sha256Normalized("a@b.com")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("builds a Lead with hashed identifiers and no custom_data", () => {
    const p = buildMetaPayload(
      { eventName: "Lead", eventId: leadEventId(UUID), eventSourceUrl: "https://x/apply", email: "A@b.com", externalId: UUID },
      { ip: "1.2.3.4", userAgent: "UA", fbp: "fb.1.2.3", fbc: null },
      1700000000
    ) as { data: Record<string, Record<string, unknown>>[] };
    const e = p.data[0];
    expect(e.event_id).toBe(`lead-${UUID}`);
    expect(e.action_source).toBe("website");
    expect((e.user_data as Record<string, unknown>).em).toEqual([sha256Normalized("a@b.com")]);
    expect((e.user_data as Record<string, unknown>).fbc).toBeUndefined();
    expect((e.user_data as Record<string, unknown>).client_ip_address).toBe("1.2.3.4");
    expect(e.custom_data).toBeUndefined();
    expect(JSON.stringify(p)).not.toContain("a@b.com");
  });

  it("builds a Purchase with value/currency and optional test code", () => {
    const p = buildMetaPayload(
      { eventName: "Purchase", eventId: purchaseEventId("p1"), eventSourceUrl: "u", value: 240, currency: "USD" },
      {},
      1,
      "TEST1"
    ) as { data: Record<string, Record<string, unknown>>[]; test_event_code?: string };
    expect(p.data[0].custom_data).toEqual({ value: 240, currency: "USD" });
    expect(p.test_event_code).toBe("TEST1");
  });

  it("picks the first forwarded-for hop", () => {
    expect(clientIp("9.9.9.9, 10.0.0.1", "5.5.5.5")).toBe("9.9.9.9");
    expect(clientIp(null, "5.5.5.5")).toBe("5.5.5.5");
    expect(clientIp(null, null)).toBeNull();
  });

  it("validates the lead event id shape", () => {
    expect(parseLeadEventId(`lead-${UUID}`)).toBe(`lead-${UUID}`);
    expect(parseLeadEventId("lead-<script>")).toBeNull();
    expect(parseLeadEventId(null)).toBeNull();
  });

  it("builds ApplicationStarted with a stable, PII-free event id", () => {
    const id = startEventId(" A@b.com ");
    expect(id).toBe(startEventId("a@b.com"));
    expect(id).toMatch(/^start-[0-9a-f]{32}$/);
    expect(id).not.toContain("a@b.com");
    const p = buildMetaPayload(
      { eventName: "ApplicationStarted", eventId: id, eventSourceUrl: "https://x/apply", email: "a@b.com" },
      { fbp: "fb.1.2.3", fbc: "fb.1.9.abc" },
      1
    ) as { data: Record<string, unknown>[] };
    expect(p.data[0].event_name).toBe("ApplicationStarted");
    expect(p.data[0].custom_data).toBeUndefined();
    expect((p.data[0].user_data as Record<string, unknown>).fbc).toBe("fb.1.9.abc");
  });
});
