// Unit tests for tenant host.
import { describe, expect, it } from "vitest";
import {
  hostConfigFromEnv,
  isLocalHost,
  normalizeHostname,
  tenantKeyFromHost,
  type HostConfig,
} from "./tenant-host";

const plain: HostConfig = { rootDomain: null, devSlug: null };
const wildcard: HostConfig = { rootDomain: "lms.example.com", devSlug: "main" };

describe("normalizeHostname", () => {
  it("lower-cases and strips port and trailing dot", () => {
    expect(normalizeHostname("LMS.example.edu:443")).toBe("lms.example.edu");
    expect(normalizeHostname("lms.example.edu.")).toBe("lms.example.edu");
  });
  it("handles IPv6 brackets and empties", () => {
    expect(normalizeHostname("[::1]:3000")).toBe("::1");
    expect(normalizeHostname("")).toBe("");
    expect(normalizeHostname(null)).toBe("");
    expect(normalizeHostname(undefined)).toBe("");
  });
});

describe("isLocalHost", () => {
  it("recognises loopback names", () => {
    expect(isLocalHost("localhost")).toBe(true);
    expect(isLocalHost("127.0.0.1")).toBe(true);
    expect(isLocalHost("::1")).toBe(true);
    expect(isLocalHost("lms.example.edu")).toBe(false);
  });
});

describe("tenantKeyFromHost", () => {
  it("uses the hostname itself for registered/custom hosts", () => {
    expect(tenantKeyFromHost("lms.example.edu", plain)).toBe("lms.example.edu");
    expect(tenantKeyFromHost("lectern.example.test", plain)).toBe("lectern.example.test");
    expect(tenantKeyFromHost("LMS.example.edu:443", plain)).toBe("lms.example.edu");
  });
  it("returns null when there is no host", () => {
    expect(tenantKeyFromHost(null, plain)).toBeNull();
    expect(tenantKeyFromHost("", plain)).toBeNull();
  });
  it("local hosts use the dev slug, else null", () => {
    expect(tenantKeyFromHost("localhost:3000", plain)).toBeNull();
    expect(tenantKeyFromHost("localhost:3000", wildcard)).toBe("main");
    expect(tenantKeyFromHost("127.0.0.1:3000", { rootDomain: null, devSlug: "beta" })).toBe("beta");
    expect(tenantKeyFromHost("localhost", { rootDomain: null, devSlug: "Not A Slug!" })).toBeNull();
  });
  it("maps <slug>.<rootDomain> to a slug when a root domain is configured", () => {
    expect(tenantKeyFromHost("tenant-b.lms.example.com", wildcard)).toBe("tenant-b");
    expect(tenantKeyFromHost("a.b.lms.example.com", wildcard)).toBeNull(); // one label only
    expect(tenantKeyFromHost("lms.example.com", wildcard)).toBe("lms.example.com"); // bare root = a plain host
  });
  it("ignores the root domain when none is configured", () => {
    expect(tenantKeyFromHost("tenant-b.lms.example.com", plain)).toBe("tenant-b.lms.example.com");
  });
});

describe("hostConfigFromEnv", () => {
  it("reads and lower-cases env", () => {
    expect(hostConfigFromEnv({ NEXT_PUBLIC_ROOT_DOMAIN: " LMS.Example.com ", NEXT_PUBLIC_DEV_TENANT_SLUG: "Main" })).toEqual({
      rootDomain: "lms.example.com",
      devSlug: "main",
    });
    expect(hostConfigFromEnv({})).toEqual({ rootDomain: null, devSlug: null });
  });
});
