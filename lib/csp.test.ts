// Tests for the CSP builder: required lockdown directives, allowed third parties, dev vs prod.
import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp";

function directive(csp: string, name: string): string[] {
  const d = csp.split("; ").find((x) => x.startsWith(name + " "));
  return d ? d.split(" ").slice(1) : [];
}

describe("buildCsp", () => {
  const prod = buildCsp({ supabaseUrl: "https://abc.supabase.co/rest/v1" });

  it("locks down plugins, base tag, form targets and framing", () => {
    expect(directive(prod, "object-src")).toEqual(["'none'"]);
    expect(directive(prod, "base-uri")).toEqual(["'self'"]);
    expect(directive(prod, "form-action")).toEqual(["'self'"]);
    expect(directive(prod, "frame-ancestors")).toEqual(["'self'"]);
    expect(directive(prod, "default-src")).toEqual(["'self'"]);
  });

  it("never allows eval in production, only in dev", () => {
    expect(directive(prod, "script-src")).not.toContain("'unsafe-eval'");
    expect(directive(buildCsp({ dev: true }), "script-src")).toContain("'unsafe-eval'");
  });

  it("allows the Supabase origin (https and wss) but not arbitrary hosts", () => {
    const connect = directive(prod, "connect-src");
    expect(connect).toContain("https://abc.supabase.co");
    expect(connect).toContain("wss://abc.supabase.co");
    expect(connect).not.toContain("*");
    expect(directive(prod, "script-src")).not.toContain("https:");
  });

  it("allows the video and document embeds the lessons use", () => {
    const frames = directive(prod, "frame-src");
    expect(frames).toContain("https://www.youtube-nocookie.com");
    expect(frames).toContain("https://view.officeapps.live.com");
    expect(frames).toContain("https://*.cloudflarestream.com");
  });

  it("copes with a missing or malformed Supabase URL", () => {
    expect(() => buildCsp({})).not.toThrow();
    expect(directive(buildCsp({ supabaseUrl: "not a url" }), "connect-src")).not.toContain("not");
  });
});
