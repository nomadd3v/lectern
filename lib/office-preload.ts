// Library module: office preload.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { STORAGE_BUCKET } from "@/lib/storage-paths";

/** How many Office files per page get their Microsoft viewer preloaded in the background. */
export const OFFICE_PRELOAD_LIMIT = 2;

/**
 * Signed (view, not download) URLs for the first OFFICE_PRELOAD_LIMIT Office files on a page, minted
 * under the requesting user's session so storage RLS decides exactly as it does for /files.
 * 60 minutes, same as the viewer page. Keyed by row id.
 */
export async function officePreloadUrls(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, any, any>,
  rows: ReadonlyArray<{ id: string; storage_path: string | null }>,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(
    rows
      .filter((r) => r.storage_path)
      .slice(0, OFFICE_PRELOAD_LIMIT)
      .map(async (r) => {
        const { data } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(r.storage_path as string, 3600);
        if (data) out.set(r.id, data.signedUrl);
      }),
  );
  return out;
}
