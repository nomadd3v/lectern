// Library module: tenant.
import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { TENANT_KEY_HEADER } from "@/lib/tenant-host";

// Tenant resolution: routing key -> Tenant row. SERVER-ONLY.
//
// proxy.ts derives the key from the Host header (lib/tenant-host.ts) and stamps it on
// the request as `x-tenant-key`. This module turns the key into a row through the
// anon-callable `lectern.resolve_tenant` RPC (the tenants table itself is closed to
// anon), cached in-process for a short TTL.
//
// Fallback: a host that matches no tenant (Vercel preview URLs, a not-yet-registered
// domain, local dev) resolves to the DEFAULT tenant (`main` unless
// NEXT_PUBLIC_DEFAULT_TENANT_SLUG says otherwise) so the live site and previews never
// 404 on a routing miss. Set TENANT_STRICT=1 to turn the fallback off once every
// production host is registered in tenants.hosts.

export type Tenant = {
  id: string;
  slug: string;
  name: string;
  hosts: string[];
  features: Record<string, unknown>;
  vocabulary: Record<string, unknown>;
  processor: "payarc" | "stripe";
  theme: Record<string, unknown>;
};

const TTL_MS = 60_000;
const cacheStore = new Map<string, { at: number; tenant: Tenant | null }>();

function anonClient() {
  return createSupabaseClient<Database, "lectern">(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { db: { schema: "lectern" }, auth: { persistSession: false, autoRefreshToken: false } }
  );
}

/** Resolve a slug or registered host to its Tenant (null when none; throws on transport errors). */
export async function lookupTenant(key: string): Promise<Tenant | null> {
  const k = key.trim().toLowerCase();
  if (!k) return null;
  const hit = cacheStore.get(k);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.tenant;

  const { data, error } = await anonClient().rpc("resolve_tenant", { p_key: k });
  // Throw rather than cache a transient failure as "no such tenant".
  if (error) throw new Error(`resolve_tenant(${k}): ${error.message}`);
  const row = data?.[0];
  const tenant: Tenant | null = row
    ? {
        id: row.id,
        slug: row.slug,
        name: row.name,
        hosts: row.hosts,
        features: (row.features ?? {}) as Record<string, unknown>,
        vocabulary: (row.vocabulary ?? {}) as Record<string, unknown>,
        processor: row.processor === "stripe" ? "stripe" : "payarc",
        theme: (row.theme ?? {}) as Record<string, unknown>,
      }
    : null;
  cacheStore.set(k, { at: Date.now(), tenant });
  return tenant;
}

/** Drop the in-process cache (tests / after editing a tenant row). */
export function clearTenantCache(): void {
  cacheStore.clear();
}

/**
 * The tenant this request is addressed to. Cached per request. Null only when
 * TENANT_STRICT=1 and the host is unregistered, the default tenant is missing, or the lookup failed.
 */
export const getTenant = cache(async (): Promise<Tenant | null> => {
  // headers() stays OUTSIDE the try: it signals "this render is dynamic" by throwing, and
  // swallowing that would let Next prerender a page with no tenant.
  const key = (await headers()).get(TENANT_KEY_HEADER);
  try {
    if (key) {
      const found = await lookupTenant(key);
      if (found) return found;
      if (process.env.TENANT_STRICT === "1") return null;
    }
    const fallback = (process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ?? "main").trim().toLowerCase();
    return await lookupTenant(fallback);
  } catch (e) {
    // Transient lookup failure: degrade to "no tenant" for this request (logged). RLS still
    // isolates data by profile; only the host-vs-profile UX check and the tenant header are
    // skipped (TENANT_STRICT=1 makes the auth gates fail closed instead).
    console.error("[getTenant]", e);
    return null;
  }
});

/** Like getTenant() but throws: for call sites that cannot proceed without one. */
export async function requireTenant(): Promise<Tenant> {
  const tenant = await getTenant();
  if (!tenant) throw new Error("No tenant for this host");
  return tenant;
}
