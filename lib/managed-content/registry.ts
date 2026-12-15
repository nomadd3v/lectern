// Library module: registry.
import type { ReactNode } from "react";
import { applyManagedContent } from "@/lib/managed-content/walk";
import type { SlotDef, SlotManifest } from "@/lib/managed-content/types";
import { aboutManagedCopy } from "@/lib/managed-content/pages/about";
import {
  applyEntryCopy,
  applySentCopy,
} from "@/lib/managed-content/pages/apply";
import {
  dashboardStaffCopy,
  dashboardStudentCopy,
} from "@/lib/managed-content/pages/dashboard";
import { accountCopy } from "@/lib/managed-content/pages/account";
import { loginCopy, signupCopy } from "@/lib/managed-content/pages/auth";
import { billingCopy } from "@/lib/managed-content/pages/billing";
import { certificatesCopy } from "@/lib/managed-content/pages/certificates";
import { coursesIndexCopy } from "@/lib/managed-content/pages/courses";
import {
  gradesStaffCopy,
  gradesStudentCopy,
} from "@/lib/managed-content/pages/grades";
import { pendingCopy } from "@/lib/managed-content/pages/pending";
import { transcriptsCopy } from "@/lib/managed-content/pages/transcripts";

/**
 * The single registry of managed pages. Each entry is a factory returning the
 * page's STATIC JSX subtree. Manifests are derived by walking the subtree with
 * an empty override map and `mark:false` — no page ever has to render at action
 * time, and the manifest can never drift from what the page renders because
 * both use this same factory.
 */
const REGISTRY: Record<string, () => ReactNode> = {
  about: aboutManagedCopy,
  "apply-entry": applyEntryCopy,
  "apply-sent": applySentCopy,
  "dashboard-staff": dashboardStaffCopy,
  "dashboard-student": dashboardStudentCopy,
  courses: coursesIndexCopy,
  "grades-staff": gradesStaffCopy,
  "grades-student": gradesStudentCopy,
  transcripts: transcriptsCopy,
  certificates: certificatesCopy,
  billing: billingCopy,
  account: accountCopy,
  pending: pendingCopy,
  login: loginCopy,
  signup: signupCopy,
};

/** Human-facing metadata + the live route each managed page is edited on. */
export const PAGE_META: Record<string, { path: string; label: string }> = {
  about: { path: "/about", label: "About the Seminary" },
  "apply-entry": { path: "/apply", label: "Apply — first visit (public)" },
  "apply-sent": { path: "/apply", label: "Apply — email sent (public)" },
  "dashboard-staff": { path: "/dashboard", label: "Dashboard — staff view" },
  "dashboard-student": {
    path: "/dashboard",
    label: "Dashboard — student view",
  },
  courses: { path: "/courses", label: "Courses — the index" },
  "grades-staff": { path: "/grades", label: "Grades — staff view" },
  "grades-student": { path: "/grades", label: "Grades — student view" },
  transcripts: { path: "/transcripts", label: "Transcript" },
  certificates: { path: "/certificates", label: "Certificates" },
  billing: { path: "/billing", label: "Tuition & Billing" },
  account: { path: "/account", label: "Account settings" },
  pending: { path: "/pending", label: "Awaiting approval" },
  login: { path: "/login", label: "Sign in (public)" },
  signup: { path: "/signup", label: "Create an account (public)" },
};

export type ManagedPageEntry = { slug: string; path: string; label: string };

export function listManagedPages(): ManagedPageEntry[] {
  return Object.keys(REGISTRY).map((slug) => ({
    slug,
    path: PAGE_META[slug]?.path ?? "/",
    label: PAGE_META[slug]?.label ?? slug,
  }));
}

/** The manifest of editable slots for a page, or null for an unknown slug. */
export function getSlotManifest(slug: string): SlotManifest | null {
  const factory = REGISTRY[slug];
  if (!factory) return null;
  const collect: SlotDef[] = [];
  applyManagedContent(factory(), {}, { mark: false, collect });
  return collect;
}
