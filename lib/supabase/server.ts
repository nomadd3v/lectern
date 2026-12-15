// Library module: server.
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenant } from "@/lib/tenant";
import { TENANT_SLUG_HEADER } from "@/lib/tenant-host";
import type { Database } from "./types";

/**
 * Server-side Supabase client (anon key + request cookies for the session).
 * All queries default to the lectern schema. RLS is the enforcement layer.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // RLS resolves the tenant from the caller's profile; for anon / profile-less callers
  // (public pages, "request access") it reads this header (lectern.request_tenant_id).
  const tenant = await getTenant();

  return createServerClient<Database, "lectern">(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      db: { schema: "lectern" },
      global: tenant ? { headers: { [TENANT_SLUG_HEADER]: tenant.slug } } : undefined,
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // setAll called from a Server Component — cookie mutations
            // are only allowed in Route Handlers / Server Actions.
          }
        },
      },
    }
  );
}
