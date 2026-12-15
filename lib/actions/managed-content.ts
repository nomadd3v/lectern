"use server";

// Managed content (ADR-016): persistence + mutations for admin-editable page
// text slots. HEAD content lives in lectern.managed_pages.content
// ({slotId: text}); every save also appends an immutable row to
// managed_page_versions — that append IS the "automatic backup" (ADR-002-
// aligned: rollback writes a NEW version copying an old one forward, history
// is never mutated or pruned). Same mutation contract as every other domain
// file — gate, zod, supabase, FormState (lib/actions/seminary.ts house style).
//
// Every write path — human click-edit AND the AI chat lane — funnels through
// the same pure guardian(); AI output is proposed, validated, and applied
// all-or-nothing exactly like a human edit (Vellum ADR-003 doctrine).

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { isSafeInternalPath } from "@/lib/safe-redirect";
import { getProvider } from "@/lib/ai/provider";
import { toChangesMap } from "@/lib/ai/model-tasks";
import { createClient } from "@/lib/supabase/server";
import { getManagedContent } from "@/lib/managed-content/data";
import { getSlotManifest } from "@/lib/managed-content/registry";
import { guardian } from "@/lib/managed-content/guardian";
import type { FormState } from "@/lib/actions/auth";

const slugSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Invalid page slug");

/**
 * Same open-redirect guard idiom as lib/actions/auth.ts's safeNext /
 * lib/actions/feedback.ts: a bare startsWith("/") check lets `//evil.com`
 * through (browsers treat it as protocol-relative).
 */
const pathSchema = z
  .string()
  .refine((v) => isSafeInternalPath(v), "Invalid page path");

function parseChanges(
  raw: string
):
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Changes payload is not valid JSON" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: "Changes payload must be a JSON object" };
  }
  return { ok: true, data: parsed as Record<string, unknown> };
}

const saveSchema = z.object({
  slug: slugSchema,
  path: pathSchema,
  changes: z.string().min(1, "No changes submitted"),
});

/**
 * Admin-only save: validate the slot manifest exists, run guardian against
 * the proposed changes, and — only if guardian passes — merge into the HEAD
 * content map and append a version row. All-or-nothing: any guardian error
 * returns before any write happens, so nothing is applied.
 */
export async function saveManagedContent(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = saveSchema.safeParse({
    slug: formData.get("slug"),
    path: formData.get("path"),
    changes: formData.get("changes"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const admin = await requireAdmin();

  const changes = parseChanges(parsed.data.changes);
  if (!changes.ok) return { error: changes.error };

  const manifest = getSlotManifest(parsed.data.slug);
  if (!manifest) return { error: "Unknown managed page" };

  const result = guardian(manifest, changes.data);
  if (!result.ok) {
    return {
      error: result.errors
        .map((e) => `${e.slotId}: ${e.message} (${e.code})`)
        .join("; "),
    };
  }
  // guardian is the validation authority for the changes' shape; it doesn't
  // narrow `changes.data`'s TS type for us, so this cast is the one place
  // that trusts an ok:true guardian result as Record<string, string>.
  const validated = changes.data as Record<string, string>;

  const supabase = await createClient();
  const managed = supabase;

  // Merge onto existing HEAD content rather than clobbering unrelated slots
  // (a save only carries the slots the editor actually touched).
  const { data: existing, error: readError } = await managed
    .from("managed_pages")
    .select("content")
    .eq("slug", parsed.data.slug)
    .maybeSingle();
  if (readError) return { error: readError.message };

  // content is jsonb — the guardian only ever persists {slotId: string}.
  const existingContent = (existing?.content ?? {}) as Record<string, string>;
  const mergedContent = { ...existingContent, ...validated };

  const { error: upsertError } = await managed.from("managed_pages").upsert(
    {
      tenant_id: admin.tenant_id,
      slug: parsed.data.slug,
      content: mergedContent,
      updated_at: new Date().toISOString(),
      updated_by: admin.id,
    },
    // PK is (tenant_id, slug) since 039: pages are per-tenant.
    { onConflict: "tenant_id,slug" }
  );
  if (upsertError) return { error: upsertError.message };

  // The backup: an immutable version row, never a mutation of a prior one.
  const { error: versionError } = await managed
    .from("managed_page_versions")
    .insert({
      slug: parsed.data.slug,
      content: mergedContent,
      note: "edit",
      author_id: admin.id,
    });
  if (versionError) return { error: versionError.message };

  revalidatePath(parsed.data.path);
  return null;
}

const rollbackSchema = z.object({
  slug: slugSchema,
  path: pathSchema,
  versionId: z.uuid(),
});

/**
 * Admin-only rollback: copy an old version's content forward as the new
 * HEAD, and append ANOTHER version row recording the rollback — history is
 * never truncated or overwritten, only ever appended to.
 */
export async function rollbackManagedContent(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = rollbackSchema.safeParse({
    slug: formData.get("slug"),
    path: formData.get("path"),
    versionId: formData.get("versionId"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const admin = await requireAdmin();

  const supabase = await createClient();
  const managed = supabase;

  const { data: version, error: versionFetchError } = await managed
    .from("managed_page_versions")
    .select("content, slug")
    .eq("id", parsed.data.versionId)
    .eq("slug", parsed.data.slug)
    .maybeSingle();
  if (versionFetchError) return { error: versionFetchError.message };
  if (!version) return { error: "Version not found for this page" };

  const { error: upsertError } = await managed.from("managed_pages").upsert(
    {
      tenant_id: admin.tenant_id,
      slug: parsed.data.slug,
      content: version.content,
      updated_at: new Date().toISOString(),
      updated_by: admin.id,
    },
    // PK is (tenant_id, slug) since 039: pages are per-tenant.
    { onConflict: "tenant_id,slug" }
  );
  if (upsertError) return { error: upsertError.message };

  const { error: versionError } = await managed
    .from("managed_page_versions")
    .insert({
      slug: parsed.data.slug,
      content: version.content,
      note: `rollback to ${parsed.data.versionId.slice(0, 8)}`,
      author_id: admin.id,
    });
  if (versionError) return { error: versionError.message };

  revalidatePath(parsed.data.path);
  return null;
}

const chatSchema = z.object({
  slug: slugSchema,
  path: pathSchema,
  message: z.string().trim().min(1, "Say what you'd like changed").max(500),
});

/** Chat lane result — richer than FormState because the reply IS the UX. */
export type ChatEditState = {
  error?: string;
  reply?: string;
  applied?: number;
} | null;

/**
 * Admin-only AI chat edit (ADR-016). Plain English in; the provider PROPOSES
 * slot values; the SAME guardian() that gates human edits validates them; the
 * accepted set is applied all-or-nothing and saved as a normal version
 * (note "AI: <message>") — so AI edits roll back exactly like human edits.
 * The model never writes anywhere: it returns data, this action decides.
 */
export async function chatEditManagedContent(
  _prev: ChatEditState,
  formData: FormData
): Promise<ChatEditState> {
  const parsed = chatSchema.safeParse({
    slug: formData.get("slug"),
    path: formData.get("path"),
    message: formData.get("message"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const admin = await requireAdmin();

  const manifest = getSlotManifest(parsed.data.slug);
  if (!manifest) return { error: "Unknown managed page" };

  const current = await getManagedContent(parsed.data.slug);
  const { provider } = getProvider();
  let proposal;
  try {
    proposal = await provider.proposeSlotChanges({
      message: parsed.data.message,
      slots: manifest.map((s) => ({
        id: s.id,
        label: s.label,
        current: current[s.id] ?? s.original,
      })),
    });
  } catch {
    return { error: "The AI couldn't process that request — try again." };
  }

  if (proposal.changes.length === 0) {
    return { reply: proposal.reply, applied: 0 };
  }

  const changes = toChangesMap(proposal.changes);
  const result = guardian(manifest, changes);
  if (!result.ok) {
    // All-or-nothing: one bad proposal rejects the whole set, nothing applied.
    return {
      error: `The AI's proposal was rejected: ${result.errors
        .map((e) => `${e.message} (${e.code})`)
        .join("; ")}`,
    };
  }

  const supabase = await createClient();
  const mergedContent = { ...current, ...changes };
  const { error: upsertError } = await supabase.from("managed_pages").upsert(
    {
      tenant_id: admin.tenant_id,
      slug: parsed.data.slug,
      content: mergedContent,
      updated_at: new Date().toISOString(),
      updated_by: admin.id,
    },
    // PK is (tenant_id, slug) since 039: pages are per-tenant.
    { onConflict: "tenant_id,slug" }
  );
  if (upsertError) return { error: upsertError.message };

  const { error: versionError } = await supabase
    .from("managed_page_versions")
    .insert({
      slug: parsed.data.slug,
      content: mergedContent,
      note: `AI: ${parsed.data.message.slice(0, 80)}`,
      author_id: admin.id,
    });
  if (versionError) return { error: versionError.message };

  revalidatePath(parsed.data.path);
  return { reply: proposal.reply, applied: proposal.changes.length };
}
