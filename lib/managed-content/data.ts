// Library module: data.
import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * HEAD content map for one managed page ({slotId: text}), request-cached
 * like lib/auth.ts's getProfile. Never throws: a missing row (page not yet
 * edited) or any read error must fall through to {} so the caller renders
 * its hardcoded default copy instead of failing the page.
 */
export const getManagedContent = cache(
  async (slug: string): Promise<Record<string, string>> => {
    try {
      const supabase = await createClient();
      const { data, error } = await supabase
        .from("managed_pages")
        .select("content")
        .eq("slug", slug)
        .maybeSingle();
      if (error || !data) return {};
      // content is jsonb — the guardian only ever persists {slotId: string}.
      return (data.content ?? {}) as Record<string, string>;
    } catch {
      return {};
    }
  }
);

export type ManagedPageVersionSummary = {
  id: string;
  note: string | null;
  author_id: string | null;
  created_at: string;
};

/** Last 20 versions for a page, newest first (admin-only per RLS). */
export async function getManagedVersions(
  slug: string
): Promise<ManagedPageVersionSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("managed_page_versions")
    .select("id, note, author_id, created_at")
    .eq("slug", slug)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error || !data) return [];
  return data;
}
