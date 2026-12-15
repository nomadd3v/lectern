// Host -> tenant routing key. PURE and edge-safe: no I/O, no Next/Supabase imports, so
// proxy.ts can use it and it is unit-testable in isolation (lib/tenant-host.test.ts).
// Ported from host-platform src/lib/tenant-host.ts. The DB lookup that turns the key into a
// Tenant row (lectern.resolve_tenant) lives in lib/tenant.ts.
//
// Host shapes:
//   registered host   lms.example.edu, lectern.example.test  -> the hostname itself
//                     (matched against tenants.hosts by resolve_tenant)
//   subdomain         main.<rootDomain>                                 -> "main" (a slug)
//                     (only when NEXT_PUBLIC_ROOT_DOMAIN is set)
//   local             localhost, 127.0.0.1, ::1                           -> NEXT_PUBLIC_DEV_TENANT_SLUG
//                     (null when unset: the server falls back to the default tenant)
//
// Unlike Host there is no path mode: the LMS has no `[tenant]` route segment.

export type HostConfig = {
  /** Optional wildcard root: `<slug>.<rootDomain>` names a tenant by slug. */
  rootDomain: string | null;
  /** Tenant slug used on local hosts (dev only). */
  devSlug: string | null;
};

export const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "::1"];

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export function hostConfigFromEnv(env: Record<string, string | undefined> = process.env): HostConfig {
  const root = env.NEXT_PUBLIC_ROOT_DOMAIN?.trim().toLowerCase();
  const dev = env.NEXT_PUBLIC_DEV_TENANT_SLUG?.trim().toLowerCase();
  return { rootDomain: root || null, devSlug: dev || null };
}

/** `Host` header -> bare lowercase hostname (port, IPv6 brackets, trailing dot stripped). */
export function normalizeHostname(host: string | null | undefined): string {
  if (!host) return "";
  const h = host.trim().toLowerCase();
  const bare = h.startsWith("[") ? h.slice(1, Math.max(h.indexOf("]"), 1)) : (h.split(":")[0] ?? "");
  return bare.replace(/\.$/, "");
}

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.includes(hostname);
}

/**
 * The tenant routing key for a request host, or null when the host names no tenant
 * (empty host, or a local host with no dev slug configured).
 *
 * Preview deployments (`*-git-branch-*.vercel.app`) are not registered hosts: they
 * return their own hostname here, find no tenant, and lib/tenant.ts falls back to the
 * default tenant, so previews keep working without registering every URL.
 */
export function tenantKeyFromHost(
  host: string | null | undefined,
  config: HostConfig = hostConfigFromEnv()
): string | null {
  const hostname = normalizeHostname(host);
  if (!hostname) return null;
  if (isLocalHost(hostname)) return config.devSlug && SLUG_RE.test(config.devSlug) ? config.devSlug : null;

  if (config.rootDomain) {
    const suffix = `.${config.rootDomain}`;
    if (hostname.endsWith(suffix)) {
      const sub = hostname.slice(0, -suffix.length);
      return SLUG_RE.test(sub) ? sub : null;
    }
  }
  return hostname;
}

/** Header the proxy stamps with the routing key (always overwritten, never trusted from the client). */
export const TENANT_KEY_HEADER = "x-tenant-key";
/** Header the Supabase clients send so RLS can resolve the tenant for anon / profile-less callers. */
export const TENANT_SLUG_HEADER = "x-tenant-slug";
