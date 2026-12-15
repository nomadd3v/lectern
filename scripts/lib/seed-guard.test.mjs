// Unit tests for seed guard.
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isLocalUrl } from "./seed-guard.mjs";

const scriptsDir = path.resolve(import.meta.dirname, "..");

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("seed guard", () => {
  it("only loopback URLs are local", () => {
    expect(isLocalUrl("http://127.0.0.1:54321")).toBe(true);
    expect(isLocalUrl("http://localhost:54321")).toBe(true);
    expect(isLocalUrl("https://abcdefghijklmnopqrst.supabase.co")).toBe(false);
    expect(isLocalUrl("https://127.0.0.1.evil.com")).toBe(false);
    expect(isLocalUrl("not a url")).toBe(false);
  });

  it.each(["seed-test-users", "seed-demo-community"])(
    "%s refuses a hosted project and a missing password",
    (name) => {
      const run = (env) => {
        try {
          execFileSync("node", [path.join(scriptsDir, `${name}.mjs`)], {
            env: { PATH: process.env.PATH, ...env },
            encoding: "utf8",
            stdio: "pipe",
          });
          return { code: 0, err: "" };
        } catch (e) {
          return { code: e.status, err: String(e.stderr) };
        }
      };
      const hosted = run({ SEED_API_URL: "https://x.supabase.co", SEED_SERVICE_ROLE_KEY: "k" });
      expect(hosted.code).toBe(1);
      expect(hosted.err).toMatch(/Refusing/);
      const refSet = run({
        SEED_API_URL: "http://127.0.0.1:54321",
        SEED_SERVICE_ROLE_KEY: "k",
        SUPABASE_PROJECT_REF: "abc",
      });
      expect(refSet.code).toBe(1);
      expect(refSet.err).toMatch(/hosted project/);
    }
  );

  it("no password literal remains under scripts/", () => {
    const re = /(Example-?Seminary-|Example-Seminary-|Pr0be!)/;
    const hits = walk(scriptsDir)
      .filter((f) => /\.(mjs|js|ts|sh|py|sql)$/.test(f) && !f.endsWith(".test.mjs"))
      .filter((f) => re.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
