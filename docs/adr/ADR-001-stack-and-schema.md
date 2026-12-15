# ADR-001: Custom Next.js + Supabase LMS on a shared Supabase project

**Date**: 2026-07-10  **Status**: Accepted

**Context**: Example Seminary needs an LMS "quick and right". Off-the-shelf
options (Moodle, TalentLMS, Canvas — see Prof. Rivera's July 2026 email) were
considered by the client; the owner chose a custom build for control, zero
per-user licensing, and same-day deployability on existing infrastructure.

**Decision**:
- Next.js 16 App Router + React 19 + TS strict + Tailwind 4 on Vercel
  — matches sibling apps (a sibling app pattern).
- Supabase native auth via `@supabase/ssr`; shared project
  `<project-ref>` with a dedicated `lectern` Postgres schema exposed
  through PostgREST; RLS on every table is the enforcement layer.
- Quiz integrity structurally enforced: answers in a staff-only table,
  attempts insertable only via a security-definer RPC.
- Markdown (not WYSIWYG) for all rich text; direct browser→Storage uploads.

**Consequences**:
- (+) No vendor lock-in or per-student fees; full control over seminary
  features (certificates, cohorts) later.
- (+) Reuses existing credential/deploy rails; one day to production.
- (−) Custom code to maintain vs. Moodle's ecosystem; no SCORM import.
- (−) Shared auth.users with a sibling app requires an `app_source`
  metadata guard on the profile trigger and append-only auth config changes.

**Alternatives Considered**: Managed Moodle (fastest to "working LMS" but not
custom, monthly hosting, heavy for a small seminary); TalentLMS (per-active-
user pricing scales badly); separate Supabase project (cleaner isolation but
new billing + credential surface; schema isolation is the established pattern
on this project — see reclaim, rezd/coordinator).
