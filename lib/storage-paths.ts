/**
 * Single source of truth for Storage object paths. The RLS policies in
 * supabase/migrations/002_lectern_storage.sql (materials/submissions) and
 * 005 (resources) parse these exact segment layouts — change them together
 * or not at all.
 */
export const STORAGE_BUCKET = "lectern";

/** Strip characters that break storage keys or signed URLs. */
export function sanitizeFilename(name: string): string {
  return name.replace(/[^\w.\-() ]+/g, "_").slice(0, 128) || "file";
}

/**
 * Turn a raw filename into a readable default title: strip the extension,
 * turn underscores/dashes into spaces, and capitalize each word.
 * "my_lesson-notes_v2.pdf" -> "My Lesson Notes V2". Used as the starting
 * title for uploaded files, before the metadata insert — teachers can still
 * edit it.
 */
export function prettifyFilename(filename: string): string {
  const withoutExtension = filename.replace(/\.[^./\\]+$/, "");
  const spaced = withoutExtension.replace(/[_-]+/g, " ").trim();
  if (!spaced) return filename;
  return spaced
    .split(/\s+/)
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

export function materialPath(
  courseId: string,
  lessonId: string,
  filename: string
): string {
  return `materials/${courseId}/${lessonId}/${Date.now()}-${sanitizeFilename(filename)}`;
}

export function resourcePath(courseId: string, filename: string): string {
  return `resources/${courseId}/${Date.now()}-${sanitizeFilename(filename)}`;
}

/** Seminary-wide resources (ADR-010) — member-read, staff-write prefix. */
export function seminaryResourcePath(filename: string): string {
  return `seminary/${Date.now()}-${sanitizeFilename(filename)}`;
}

/**
 * Application documents (ADR-011) — diploma/GED, optional transcripts uploaded
 * by a prospective student. Keyed by the applicant's uid: the storage RLS in
 * migration 017 authorizes INSERT/SELECT by the `[2]` path segment
 * (`= auth.uid()`), NOT by membership (applicants are pending, not members).
 * Owner-write, owner-or-admin-read; no delete (ADR-002).
 */
export function applicationDocPath(userId: string, filename: string): string {
  return `applications/${userId}/${Date.now()}-${sanitizeFilename(filename)}`;
}

export function submissionPath(
  courseId: string,
  assignmentId: string,
  studentId: string,
  filename: string
): string {
  return `submissions/${courseId}/${assignmentId}/${studentId}/${Date.now()}-${sanitizeFilename(filename)}`;
}

/**
 * Intake staging path for the authoring "Import" tab (P3.2): uploaded docx/pdf
 * files land here browser→Storage, then the server reads them FROM Storage via
 * `readIngestFile` (never from a request body — Vercel body limit). The
 * `ingest/{courseId}/` prefix is the one the read helper validates against, so
 * keep this layout and that check in lock-step.
 */
export function ingestPath(courseId: string, filename: string): string {
  return `ingest/${courseId}/${Date.now()}-${sanitizeFilename(filename)}`;
}

/**
 * Staged images extracted from an ingest PDF (staff-only prefix, same RLS as
 * ingestPath). Content-hash keyed — NO timestamp — so re-extracting the same
 * document reuses the same objects (upsert) instead of accumulating copies.
 * Accepted images are re-materialized to materialPath (student-readable);
 * these staged copies stay behind, like ingest originals (ADR-002: no
 * app-side deletes).
 */
export function ingestImagePath(courseId: string, hash: string): string {
  return `ingest/${courseId}/images/${hash}.png`;
}
