// Shared guard for scripts that create accounts with known passwords.
// - Refuses to run unless the target Supabase API is a LOCAL stack.
// - Passwords come from the environment only; nothing is hardcoded or printed.
import { randomBytes } from "node:crypto";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** True only for loopback hosts. Pure, so it is unit-tested. */
export function isLocalUrl(value) {
  try {
    return LOCAL_HOSTS.has(new URL(String(value)).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Returns { url, serviceKey } for a local Supabase stack, or exits.
 * Env: SEED_API_URL (e.g. http://127.0.0.1:54321), SEED_SERVICE_ROLE_KEY.
 * A hosted project ref (SUPABASE_PROJECT_REF) is refused outright.
 */
export function requireLocalTarget(env = process.env) {
  const url = env.SEED_API_URL;
  if (!url || !isLocalUrl(url)) {
    console.error(
      "Refusing to run: SEED_API_URL must be set to a local Supabase API (localhost / 127.0.0.1)."
    );
    process.exit(1);
  }
  if (env.SUPABASE_PROJECT_REF) {
    console.error(
      "Refusing to run: SUPABASE_PROJECT_REF is set; these seed scripts never target a hosted project."
    );
    process.exit(1);
  }
  const serviceKey = env.SEED_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    console.error("SEED_SERVICE_ROLE_KEY not set");
    process.exit(1);
  }
  return { url: url.replace(/\/$/, ""), serviceKey };
}

/** Read a password from the environment (min 12 chars) or exit. Never echoes it. */
export function requirePassword(name, env = process.env) {
  const v = env[name];
  if (!v || v.length < 12) {
    console.error(`${name} must be set in the environment (at least 12 characters).`);
    process.exit(1);
  }
  return v;
}

/** Throwaway random credential for one-off probes. */
export function randomPassword() {
  return `Aa1!${randomBytes(12).toString("base64url")}`;
}
