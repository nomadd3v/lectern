import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./types";

/**
 * Browser-side Supabase client. All queries default to the lectern schema.
 * Used only where the browser must talk to Supabase directly (file uploads,
 * auth state) — everything else goes through server components/actions.
 */
export function createClient() {
  return createBrowserClient<Database, "lectern">(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { db: { schema: "lectern" } }
  );
}
