// Unit tests for the signIn server action: input validation, the per-IP and per-email
// throttle, the generic failure text, and the success redirect.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = { allow: true, keys: [] as string[], signInError: null as null | { message: string }, attempts: 0 };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));
vi.mock("@/lib/rate-limit", () => ({
  clientIp: () => "203.0.113.7",
  rateLimit: async (key: string) => {
    state.keys.push(key);
    return state.allow;
  },
}));
vi.mock("@/lib/tenant", () => ({ getTenant: async () => ({ id: "t1", slug: "main" }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: async () => {
        state.attempts++;
        return { error: state.signInError };
      },
    },
  }),
}));

import { signIn } from "./auth";

function form(email: string, password: string) {
  const f = new FormData();
  f.set("email", email);
  f.set("password", password);
  return f;
}

beforeEach(() => {
  state.allow = true;
  state.keys = [];
  state.signInError = null;
  state.attempts = 0;
});

describe("signIn", () => {
  it("rejects malformed input before touching the throttle or the provider", async () => {
    expect(await signIn(null, form("not-an-email", "x"))).toEqual({ error: "Please enter a valid email" });
    expect(state.keys).toHaveLength(0);
    expect(state.attempts).toBe(0);
  });

  it("throttles per IP and per hashed email, and never stores the raw address", async () => {
    await expect(signIn(null, form("Person@Example.test", "pw"))).rejects.toThrow("NEXT_REDIRECT");
    expect(state.keys[0]).toBe("signin:ip:203.0.113.7");
    expect(state.keys[1]).toMatch(/^signin:email:[0-9a-f]{32}$/);
    expect(state.keys.join(" ")).not.toContain("person");
  });

  it("treats email case-insensitively for the throttle key", async () => {
    await expect(signIn(null, form("A@Example.test", "pw"))).rejects.toThrow();
    await expect(signIn(null, form("a@example.test", "pw"))).rejects.toThrow();
    expect(state.keys[1]).toBe(state.keys[3]);
  });

  it("refuses without calling the provider once the limit is hit", async () => {
    state.allow = false;
    const res = await signIn(null, form("a@example.test", "pw"));
    expect(res?.error).toMatch(/Too many sign-in attempts/);
    expect(state.attempts).toBe(0);
  });

  it("returns one generic message for a wrong password", async () => {
    state.signInError = { message: "Invalid login credentials" };
    expect(await signIn(null, form("a@example.test", "bad"))).toEqual({ error: "Invalid email or password" });
  });

  it("redirects to a safe internal path on success", async () => {
    const f = form("a@example.test", "pw");
    f.set("next", "//evil.test");
    await expect(signIn(null, f)).rejects.toMatchObject({ url: "/dashboard" });
  });
});
