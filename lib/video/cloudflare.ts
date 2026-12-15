import "server-only";
import { createPrivateKey, createSign } from "node:crypto";

/**
 * Cloudflare Stream signed-URL tokens (ADR-025). The token is an RS256 JWT built locally
 * with the account's signing key, so there is no Cloudflare API call per view and no new
 * npm dependency. The Stream API token is NOT used by the app.
 *
 *   header  { alg: "RS256", kid }
 *   payload { sub: <video uid>, kid, exp, nbf }
 *
 * CF_STREAM_JWK is the base64 of the JWK JSON returned once by POST /stream/keys.
 */

export type StreamConfig = { keyId: string; jwkBase64: string; customerCode: string };

const b64u = (b: Buffer | string): string => Buffer.from(b).toString("base64url");

export function signStreamToken(
  cfg: Pick<StreamConfig, "keyId" | "jwkBase64">,
  uid: string,
  ttlSeconds: number,
  nowMs: number = Date.now()
): { token: string; expiresAt: string } {
  const jwk = JSON.parse(Buffer.from(cfg.jwkBase64, "base64").toString("utf8"));
  const key = createPrivateKey({ key: jwk, format: "jwk" });
  const nowS = Math.floor(nowMs / 1000);
  const exp = nowS + ttlSeconds;
  const header = b64u(JSON.stringify({ alg: "RS256", kid: cfg.keyId }));
  const payload = b64u(JSON.stringify({ sub: uid, kid: cfg.keyId, exp, nbf: nowS - 30 }));
  const signature = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(key);
  return {
    token: `${header}.${payload}.${b64u(signature)}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}
