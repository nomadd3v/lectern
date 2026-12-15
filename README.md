# Lectern

[![CI](https://github.com/nomadd3v/lectern/actions/workflows/ci.yml/badge.svg)](https://github.com/nomadd3v/lectern/actions/workflows/ci.yml)

A multi-tenant learning management system for small seminaries, Bible colleges and
church training programmes. This repository is a sanitized portfolio copy: all
institution names, people and contact details in the screenshots, seed data and
fixtures are placeholders ("Example Seminary", `example.edu`, sandbox payment keys).
The code integrates PayArc, a real payment processor.

## Screenshots

Captured from the local demo stack below, with synthetic seed data only.

| | |
|---|---|
| ![Admin dashboard](docs/screenshots/dashboard.png) | ![Course overview](docs/screenshots/course.png) |
| ![Lesson view](docs/screenshots/lesson.png) | ![User management](docs/screenshots/users.png) |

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

### Local demo (no Supabase account needed)

Needs Docker, Node 20+ and `psql`. This starts Postgres, auth and the REST API locally
(loopback only, throwaway credentials), applies all migrations and seeds synthetic people
and two courses.

```bash
npm install
node demo/keys.mjs > demo/.env                       # random JWT secret + signed demo keys
echo "DEMO_API_PORT=54380" >> demo/.env; echo "DEMO_DB_PORT=54422" >> demo/.env; echo "DEMO_APP_PORT=3000" >> demo/.env
docker compose -f docker-compose.demo.yml --env-file demo/.env up -d
bash demo/seed.sh                                     # prints the env and sign-in details
```

`demo/seed.sh` ends by printing the `npm run dev` command with the right environment;
sign in at http://localhost:3000/login. With `AI_PROVIDER=simulated` no AI key is needed, and
with no `PAYARC_MERCHANT_KEY` the payment screens degrade gracefully.
`docker compose -f docker-compose.demo.yml --env-file demo/.env down -v` removes everything.

### Your own Supabase project

```bash
cp .env.example .env.local     # fill in the project's URL, anon key and service key
```

Apply `supabase/migrations/*.sql` in order to an empty project, then `npm run dev`.
The seed scripts (`scripts/seed-*.mjs`) refuse to run against anything but a local stack.

Checks: `npm run typecheck` · `npm run lint` · `npm test` · `npm run build`.

## Layout

- `app/` routes (public, authenticated `(app)`, and `api/` handlers) · `components/` UI
- `lib/` domain logic, server actions (`lib/actions`), AI, ingestion, billing, tenancy
- `supabase/migrations` schema + RLS (with a test per late migration) · `supabase/rollback`
- `scripts/` seed and verification scripts · `docs/` decisions (ADRs), business rules, API notes

## Security notes

Row-level security on every table, zod-validated server actions that re-check the caller's role,
a Content-Security-Policy and the usual headers (`lib/csp.ts`, `next.config.ts`), a per-IP and
per-account sign-in throttle (`lib/actions/auth.ts`), constant-time secret comparison on the cron and
webhook routes. Known limitations: the CSP keeps `'unsafe-inline'` for scripts (Next's bootstrap), and the
link-title fetcher has a documented DNS-rebinding window (staff-only).

## Development history

This public copy starts with a fresh history. The product was built in a private repository; this card is generated from that repository's git log (all branches) and GitHub's language stats on 2026-12-14.

![Development history](docs/development-history.svg)

## Licence

All rights reserved; source shown for portfolio review. See `LICENSE`.
