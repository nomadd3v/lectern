// Server actions: metadata.
"use server";

import { z } from "zod";
import { getYouTubeId } from "@/components/markdown";
import { lookup } from "node:dns/promises";
import { requireCourseInstructor } from "@/lib/auth";
import { hostForLookup } from "@/lib/ingest/url-guard";
import { metadataUrlAllowed, resolvedAddressesSafe } from "@/lib/link-metadata-guard";

const FETCH_TIMEOUT_MS = 3000;

// Title lookup only contacts allow-listed hosts (lib/link-metadata-guard.ts),
// re-checks scheme/host and DNS on every redirect hop, rejects any resolved
// private/loopback/link-local address, and caps the bytes read.
const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 256 * 1024;

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_BODY_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  return Buffer.concat(chunks).toString("utf8");
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractTitle(html: string): string | null {
  const og = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  );
  if (og?.[1]) return decodeHtmlEntities(og[1]).trim();
  const reverseOg = html.match(
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i
  );
  if (reverseOg?.[1]) return decodeHtmlEntities(reverseOg[1]).trim();
  const title = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (title?.[1]) return decodeHtmlEntities(title[1]).trim();
  return null;
}

const inputSchema = z.object({
  courseId: z.uuid(),
  url: z.url("Enter a valid URL (https://…)"),
});

/**
 * Staff-gated title lookup for the lesson/resource link forms. YouTube URLs
 * resolve via the no-key oEmbed endpoint; everything else gets a capped,
 * https-only fetch for <title>/og:title. Never throws — always returns
 * {title} | {error} so the client can fail open (the teacher just types
 * their own title if lookup fails).
 */
export async function fetchLinkMetadata(input: {
  courseId: string;
  url: string;
}): Promise<{ title?: string; error?: string }> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await requireCourseInstructor(parsed.data.courseId);

  const youTubeId = getYouTubeId(parsed.data.url);
  if (youTubeId) {
    try {
      const res = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.data.url)}&format=json`,
        { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
      );
      if (!res.ok) return { error: "Couldn't look up that video's title" };
      const body = (await res.json()) as { title?: string };
      return body.title
        ? { title: body.title }
        : { error: "Couldn't look up that video's title" };
    } catch {
      return { error: "Couldn't look up that video's title" };
    }
  }

  let target: URL;
  try {
    target = new URL(parsed.data.url);
  } catch {
    return { error: "That doesn't look like a valid URL" };
  }
  try {
    let current = target;
    for (let hop = 0; ; hop++) {
      if (!metadataUrlAllowed(current)) {
        return { error: "That address can't be looked up" };
      }
      const addrs = await lookup(hostForLookup(current), { all: true });
      if (!resolvedAddressesSafe(addrs)) {
        return { error: "That address can't be looked up" };
      }
      const res = await fetch(current.toString(), {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { Accept: "text/html" },
        redirect: "manual",
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc || hop >= MAX_REDIRECTS) return { error: "Couldn't fetch that page" };
        current = new URL(loc, current);
        continue;
      }
      if (!res.ok) return { error: "Couldn't fetch that page" };
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("text/html")) {
        return { error: "That link doesn't look like a web page" };
      }
      const title = extractTitle(await readCapped(res));
      return title ? { title } : { error: "Couldn't find a title on that page" };
    }
  } catch {
    return { error: "Couldn't fetch that page" };
  }
}
