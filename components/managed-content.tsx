// Component: managed content.
import type { ReactNode } from "react";
import { ManagedContentEditor } from "@/components/managed-content-editor";
import { getProvider } from "@/lib/ai/provider";
import { getProfile, viewingAsStudent } from "@/lib/auth";
import { getManagedContent, getManagedVersions } from "@/lib/managed-content/data";
import { getSlotManifest } from "@/lib/managed-content/registry";
import { applyManagedContent } from "@/lib/managed-content/walk";

/**
 * Server wrapper that renders a page's managed static copy.
 *
 * It walks the SAME `subtree` the registry uses to derive the manifest (single
 * source of truth — no drift), substituting any admin-saved overrides. In edit
 * mode it also tags each editable string with a `data-mc` span and mounts the
 * client editor overlay after the content.
 *
 * Edit-mode mechanism — a `?mc=edit` search param (read by the page, passed in
 * as `edit`). Rationale: edit mode is page-scoped, ephemeral and shareable, so
 * the request-time search param is the idiomatic Next 16 signal — the admin
 * console links straight to `<path>?mc=edit`, and toggling it needs no
 * mutation. A cookie would be global + persistent and, per the Next docs, can
 * only be *set* from a Server Action/Route Handler while reading it opts the
 * whole route into dynamic rendering. The URL is never trusted on its own: the
 * admin AND (not viewing-as-student) check below is the real gate, server-side.
 */
export async function ManagedContent({
  slug,
  path,
  subtree,
  edit = false,
}: {
  slug: string;
  path: string;
  subtree: ReactNode;
  edit?: boolean;
}): Promise<ReactNode> {
  const profile = await getProfile();
  const isAdmin = profile?.role === "admin" && !(await viewingAsStudent());
  const editMode = edit && isAdmin;

  const content = await getManagedContent(slug);
  const rendered = applyManagedContent(subtree, content, { mark: editMode });

  if (!editMode) return rendered;

  const [manifest, versions] = await Promise.all([
    Promise.resolve(getSlotManifest(slug) ?? []),
    getManagedVersions(slug),
  ]);

  return (
    <>
      {rendered}
      <ManagedContentEditor
        slug={slug}
        path={path}
        manifest={manifest}
        versions={versions}
        aiSimulated={getProvider().simulated}
      />
    </>
  );
}
