// Unit tests for cloudflare.
import { generateKeyPairSync, createVerify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signStreamToken } from "./cloudflare";

describe("signStreamToken", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwkBase64 = Buffer.from(JSON.stringify(privateKey.export({ format: "jwk" }))).toString("base64");
  const uid = "b".repeat(32);
  const now = Date.UTC(2026, 11, 7, 12, 0, 0);

  it("produces an RS256 JWT that verifies against the public key", () => {
    const { token, expiresAt } = signStreamToken({ keyId: "kid123", jwkBase64 }, uid, 6 * 3600, now);
    const [h, p, s] = token.split(".");
    const header = JSON.parse(Buffer.from(h, "base64url").toString());
    const payload = JSON.parse(Buffer.from(p, "base64url").toString());
    expect(header).toEqual({ alg: "RS256", kid: "kid123" });
    expect(payload.sub).toBe(uid);
    expect(payload.kid).toBe("kid123");
    expect(payload.exp).toBe(Math.floor(now / 1000) + 6 * 3600);
    expect(payload.nbf).toBeLessThanOrEqual(Math.floor(now / 1000));
    expect(expiresAt).toBe(new Date(payload.exp * 1000).toISOString());
    const ok = createVerify("RSA-SHA256")
      .update(`${h}.${p}`)
      .verify(publicKey, Buffer.from(s, "base64url"));
    expect(ok).toBe(true);
  });
});
