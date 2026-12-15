// Library module: read from storage.
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { STORAGE_BUCKET } from "@/lib/storage-paths";

/**
 * Download an ingest file FROM Storage and return its bytes as a Buffer. The
 * server NEVER receives file bytes from a request body (Vercel body limit — the
 * repo-wide rule): the browser uploads to Storage via the existing rails, then
 * the accept-lane action hands the resulting `storagePath` here.
 *
 * Path safety: the path MUST live under this course's ingest prefix exactly —
 * `ingest/{courseId}/…` — and contain no `..` traversal segment. Combined with
 * Storage RLS (the `ingest/` read policy lands with P3.3's upload rails; until
 * then this download is authorized only for staff sessions that can already
 * read the object), this keeps one course from reading another's intake.
 */
export async function readIngestFile(
  courseId: string,
  storagePath: string
): Promise<Buffer> {
  const prefix = `ingest/${courseId}/`;
  if (!storagePath.startsWith(prefix)) {
    throw new Error("storage path outside this course's ingest prefix");
  }
  if (storagePath.split("/").some((seg) => seg === "..")) {
    throw new Error("storage path contains a traversal segment");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .download(storagePath);
  if (error || !data) {
    throw new Error(`ingest download failed: ${error?.message ?? "no data"}`);
  }
  return Buffer.from(await data.arrayBuffer());
}
