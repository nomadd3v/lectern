# Lectern

A multi-tenant learning management system for small seminaries, Bible colleges and
church training programmes. This repository is a sanitized portfolio copy: all
institution names, people, contact details and credentials are placeholders
("Example Seminary", `example.edu`, sandbox payment keys).

## What it does

- Courses, lessons (rich-text editor, embeds, fillable worksheets), assignments with
  grading, auto-graded quizzes, discussion boards, progress tracking, weighted gradebook,
  certificates and transcripts.
- Admissions: public landing and program pages, request-info and quick-start forms,
  full application with staff review, an admissions pipeline and a weekly lead email drip.
- Billing: registration fee and recurring tuition through a card processor (sandbox
  adapter), instalment tiers, scholarships and waivers, QuickBooks IIF export.
- Content ingestion: import PDFs, Word files and web pages into lesson drafts, with AI
  assistance (Anthropic, or a deterministic simulated provider for demos and tests).
- Gated class video playback with signed tokens; mobile QR hand-off for uploads.
- Per-tenant isolation enforced by Postgres row-level security (see `supabase/migrations`).

## Stack

Next.js 16 (App Router, server actions) · React 19 · TypeScript · Tailwind 4 ·
Supabase (auth, Postgres with RLS, Storage) · Lexical editor · Resend · Vitest.

## Run it

```bash
npm install
cp .env.example .env.local     # fill in a Supabase project's URL, anon key and service key
npm run dev                    # http://localhost:3000
```

Apply `supabase/migrations/*.sql` in order to an empty Supabase project, then seed demo
data with `node scripts/seed-demo-course.mjs` and `scripts/seed-demo-community.mjs`
(synthetic people only; both refuse to run against a hosted project unless forced).
With `AI_PROVIDER=simulated` no AI key is needed, and with no `PAYARC_MERCHANT_KEY`
the payment screens degrade gracefully.

Checks: `npm run typecheck` · `npm run lint` · `npm test` · `npm run build`.

## Layout

- `app/` routes (public, authenticated `(app)`, and `api/` handlers) · `components/` UI
- `lib/` domain logic, server actions (`lib/actions`), AI, ingestion, billing, tenancy
- `supabase/migrations` schema + RLS (with a test per late migration) · `supabase/rollback`
- `scripts/` seed and verification scripts · `docs/` decisions (ADRs), business rules, API notes

## Licence

All rights reserved; source shown for portfolio review. See `LICENSE`.
