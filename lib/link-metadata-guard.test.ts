// Unit tests for link metadata guard.
import { describe, expect, it } from "vitest";
import {
  metadataHostAllowed,
  metadataUrlAllowed,
  resolvedAddressesSafe,
} from "./link-metadata-guard";

const u = (s: string) => new URL(s);

describe("link metadata guard", () => {
  it("allows allow-listed hosts and subdomains over https", () => {
    expect(metadataUrlAllowed(u("https://www.biblegateway.com/passage/?q=1"))).toBe(true);
    expect(metadataUrlAllowed(u("https://en.wikipedia.org/wiki/X"))).toBe(true);
  });
  it("rejects unlisted hosts, lookalikes, http, creds, ports", () => {
    for (const s of [
      "https://example.com/",
      "https://evilwikipedia.org/",
      "https://wikipedia.org.evil.com/",
      "http://www.biblegateway.com/",
      "https://user:pw@www.biblegateway.com/",
      "https://www.biblegateway.com:8443/",
    ]) {
      expect(metadataUrlAllowed(u(s))).toBe(false);
    }
  });
  it("rejects private/metadata IP literals and localhost", () => {
    for (const s of [
      "https://127.0.0.1/",
      "https://10.0.0.5/",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/",
      "https://[::ffff:127.0.0.1]/",
      "https://localhost/",
      "https://100.64.0.1/",
    ]) {
      expect(metadataUrlAllowed(u(s))).toBe(false);
    }
  });
  it("env extends the list", () => {
    expect(metadataHostAllowed("a.church.org", "church.org")).toBe(true);
    expect(metadataHostAllowed("a.church.org", "")).toBe(false);
  });
  it("blocks when any resolved address is private or none resolve", () => {
    expect(resolvedAddressesSafe([{ address: "8.8.8.8" }])).toBe(true);
    expect(resolvedAddressesSafe([{ address: "8.8.8.8" }, { address: "10.1.1.1" }])).toBe(false);
    expect(resolvedAddressesSafe([{ address: "169.254.169.254" }])).toBe(false);
    expect(resolvedAddressesSafe([{ address: "fd00::1" }])).toBe(false);
    expect(resolvedAddressesSafe([])).toBe(false);
  });
});
