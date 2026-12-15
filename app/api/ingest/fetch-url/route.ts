// Route handler for `/api/ingest/fetch-url`.
import { lookup } from "node:dns/promises";
import type { NextRequest } from "next/server";
import { getProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  ALLOWED_CONTENT_TYPES,
  MAX_BYTES,
  MAX_REDIRECTS,
  TIMEOUT_MS,
  decideRedirect,
  hostForLookup,
  isForbiddenAddress,
  validateUrlShape,
} from "@/lib/ingest/url-guard";
import { htmlToMarkdown } from "@/lib/ingest/web-to-md";

/**
 * URL-ingest fetcher — the app's SECOND route handler (justified in ADR-007:
 * fetching a remote page is a server-side network op with no form-state to
 * return, so it can't be a server action). MUST run on the Node runtime: it uses
 * node:dns and streaming byte counting.
 *
 * SSRF posture (a design note (not included) F1/F6/F9,
 * ADR-007): staff-gated per course · https only · resolve EVERY hostname and
 * reject if ANY address is private/loopback/link-local/metadata/reserved ·
 * re-validate scheme + DNS on every redirect hop (max 3) · 10s / 5MB caps ·
 * text/html content-type allowlist · readability→turndown extraction.
 *
 * DNS-REBINDING / TOCTOU — accepted residual risk. We resolve-then-fetch, so a
 * hostname whose DNS answer changes between our lookup() and fetch()'s own
 * lookup could dial an address we never validated. Fully closing this needs an
 * undici Agent whose connect.lookup returns only our validated IP (validated ==
 * dialed); undici is not importable as a package in this runtime, so we take the
 * documented path. Residual risk is acceptable here because: the caller is
 * staff-only (a compromised-instructor threat, not anonymous), the fetched bytes
 * are only ever turned into review-gated draft markdown — never forwarded to a
 * privileged internal fetcher or reflected with credentials — and the response
 * is capped/typed. Revisit if this route is ever exposed more broadly.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

const USER_AGENT = "Mozilla/5.0 (compatible; Lectern-Ingest/1.0)";

function notFound(): Response {
  // Collapse EVERY authorization failure (signed-out, not-approved, not-staff,
  // not-this-course's-instructor, course-not-found) to one indistinguishable
  // 404 so the route never leaks course existence. This replaces
  // requireCourseInstructor() because notFound()/redirect() emit HTML/redirect
  // responses, not the JSON contract this route owes its client.
  return Response.json({ error: "Not found" }, { status: 404 });
}

function bad(error: string, status = 400): Response {
  return Response.json({ error }, { status });
}

/**
 * Inline course-instructor gate returning a boolean instead of throwing
 * notFound(). Reuses the shared cached getProfile() and replicates
 * requireCourseInstructor's predicate exactly. A non-null course fetch does NOT
 * imply authorization (students can SELECT published courses) — the role
 * predicate is still applied.
 */
async function authorizeCourseInstructor(courseId: string): Promise<boolean> {
  const profile = await getProfile();
  if (!profile || profile.status !== "approved") return false;
  const supabase = await createClient();
  const { data: course } = await supabase
    .from("courses")
    .select("id, instructor_id")
    .eq("id", courseId)
    .maybeSingle();
  if (!course) return false;
  return (
    profile.role === "admin" ||
    (profile.role === "instructor" && course.instructor_id === profile.id)
  );
}

/** Read a response body, aborting past MAX_BYTES (Content-Length is untrusted). */
async function readCapped(res: Response): Promise<string> {
  if (!res.body) throw new Error("empty response body");
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error("response exceeds size cap");
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

/** Resolve a host and return true only if EVERY address is a public unicast IP. */
async function hostIsSafe(host: string): Promise<boolean> {
  let addrs: { address: string }[];
  try {
    addrs = await lookup(host, { all: true });
  } catch {
    return false;
  }
  if (addrs.length === 0) return false;
  return !addrs.some((a) => isForbiddenAddress(a.address));
}

export async function POST(request: NextRequest): Promise<Response> {
  // --- parse body (need courseId before we can gate) ---
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return bad("invalid JSON body");
  }
  const courseId =
    body && typeof body === "object" && "courseId" in body
      ? (body as { courseId: unknown }).courseId
      : undefined;
  const rawUrl =
    body && typeof body === "object" && "url" in body
      ? (body as { url: unknown }).url
      : undefined;
  if (typeof courseId !== "string" || courseId.length === 0) {
    return bad("courseId is required");
  }

  // --- gate (collapsed 404) ---
  if (!(await authorizeCourseInstructor(courseId))) return notFound();

  // --- url shape (https only) ---
  const shape = validateUrlShape(rawUrl);
  if (!shape.ok) return bad(shape.reason);

  // --- fetch chain: one timeout budget for the whole thing; re-validate every hop ---
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let current = shape.url;

  for (let hop = 0; ; hop++) {
    if (!(await hostIsSafe(hostForLookup(current)))) {
      return bad("host resolves to a disallowed address");
    }

    let res: Response;
    try {
      res = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal,
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,application/xhtml+xml",
        },
      });
    } catch (e) {
      const msg =
        e instanceof Error && e.name === "TimeoutError"
          ? "fetch timed out"
          : "fetch failed";
      return bad(msg, 502);
    }

    const decision = decideRedirect(
      res.status,
      res.headers.get("location"),
      current
    );
    if (decision.redirect) {
      await res.body?.cancel().catch(() => {});
      if (!decision.ok) return bad(decision.reason);
      if (hop >= MAX_REDIRECTS) return bad("too many redirects");
      current = decision.url; // re-validated (scheme) here, DNS re-checked next loop
      continue;
    }

    // terminal response
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return bad(`upstream returned ${res.status}`, 502);
    }

    const contentType = (res.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
      await res.body?.cancel().catch(() => {});
      return bad(`content-type not allowed: ${contentType || "unknown"}`);
    }

    let html: string;
    try {
      html = await readCapped(res);
    } catch (e) {
      return bad(e instanceof Error ? e.message : "failed to read response");
    }

    try {
      const { title, markdown } = htmlToMarkdown(html);
      return Response.json({ title, markdown });
    } catch {
      return bad("could not extract readable content from page");
    }
  }
}
