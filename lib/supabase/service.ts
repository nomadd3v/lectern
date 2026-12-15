// Library module: service.
import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";

/**
 * SERVICE-ROLE Supabase client — bypasses RLS. Used ONLY server-side to confirm
 * payments (flip registration_payments pending -> paid) AFTER an authenticated
 * PayArc re-fetch proves settlement. There is deliberately no student/self-serve
 * UPDATE path (RLS blocks it), so this is the one way the status advances.
 *
 * NEVER import this from a client component. Unconfigured until
 * SUPABASE_SERVICE_ROLE_KEY is set (server env only).
 */

export function serviceConfigured(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function createServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY unset");
  return createSupabaseClient<Database, "lectern">(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    key,
    { db: { schema: "lectern" }, auth: { persistSession: false } }
  );
}
