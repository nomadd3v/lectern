# ADR-007: Ingestion pipeline & AI dependency

**Date**: 2026-07-18  **Status**: Accepted — as-built (shipped to main 2026-07-19, GATE C). AI default = simulated; `claude-cli` subscription lane live localhost-only; `AnthropicProvider` API lane BUILT 2026-07-19 (GATE B opened, the owner approved) — prompts/preprocessing/clamping shared across both real lanes via `lib/ai/model-tasks.ts`; prod flip DONE 2026-12-10 (see addendum 2026-12-10).

**Context**: Authoring-v2 adds a per-course "Import" tab: batch multi-file +
web-link intake, one classification pass, and a review-gated queue. Nothing
lands in course content without explicit instructor acceptance. Types:
lesson/teaching-plan, syllabus, quiz/test, reading.

**Decision**:
- **Intake rails**: files go browser→Storage (existing rails,
  `ingestPath(courseId, filename)` → `ingest/{courseId}/{ts}-{name}` in
  `lib/storage-paths.ts`); the server reads uploaded bytes FROM Storage via
  `lib/ingest/read-from-storage.ts` (`readIngestFile(courseId, storagePath)`,
  which validates the exact `ingest/{courseId}/` prefix and rejects `..`),
  never from a request body. Web links go through
  `app/api/ingest/fetch-url/route.ts` — the app's second API route (after
  `app/auth/confirm`), justified because URL fetching is a server-side network
  operation with no form-state to return, so it cannot be a server action.
  Extraction libs: `@mozilla/readability` + `linkedom` (lighter than jsdom) +
  `turndown` for web; `mammoth` (docx→html→turndown) and `pdf-parse` (text +
  paragraph reflow) for files, in `lib/ingest/{web-to-md,extract-docx,extract-pdf}.ts`.
- **SSRF hardening** (per a design note (not included)
  F1/F6/F9), all implemented in `app/api/ingest/fetch-url/route.ts` +
  `lib/ingest/url-guard.ts` (pure, e2e-tested without a server):
  - Gate: course-instructor only. The route runs on the **nodejs runtime** and
    must return a JSON contract, so it cannot use `requireCourseInstructor()`
    (which throws `notFound()`/`redirect()` — page-router control-flow emitting
    HTML/redirects). Instead it reuses the shared cached `getProfile()` and
    replicates the helper's predicate inline, collapsing **every** failure
    (signed-out, unapproved, not-staff, not-this-course's-instructor,
    course-not-found) to one indistinguishable `404 { error: "Not found" }` so
    course existence never leaks.
  - `https:` only (rejects http/file/ftp/data/etc.).
  - `dns.lookup(host, { all: true })` on every hostname; reject if ANY resolved
    address is private/loopback/link-local/metadata/reserved — 0/8, 10/8,
    100.64/10, 127/8, 169.254/16 (cloud metadata), 172.16/12, 192.168/16, `::`,
    `::1`, `fc00::/7`, `fe80::/10`, and `::ffff:` v4-mapped forms of any of
    these. Bracketed IPv6 hosts and zone-ids are stripped before lookup.
  - `redirect: "manual"`; at most 3 redirects, each hop RE-validated for scheme
    AND re-resolved+range-checked (redirect-to-private is the classic bypass).
  - One 10 s `AbortSignal.timeout` covering the whole chain; 5 MB cap by
    stream-counting bytes (Content-Length is untrusted).
  - Content-type allowlist `text/html` + `application/xhtml+xml` (split on `;`).
  - Markdown clamped to ~200 KB.
- **DNS-rebinding / TOCTOU — accepted residual risk.** We resolve-then-fetch, so
  a hostname whose DNS answer flips between our `lookup()` and `fetch()`'s own
  resolution could dial an unvalidated address. Closing this fully needs an
  `undici.Agent` whose `connect.lookup` returns only our validated IP
  (validated == dialed); `undici` is not importable as a package in Next 16's
  server runtime, so we take the documented path. The residual risk is
  acceptable here because the caller is **staff-only** (a compromised-instructor
  threat, not anonymous), the fetched bytes only ever become review-gated draft
  markdown — never forwarded to a privileged internal fetcher nor reflected with
  credentials — and the response is capped and content-type-restricted. Revisit
  if this route is ever exposed more broadly.
- **File-parser hardening (F9) — partial, with named residual risk.** Each
  parser is size-capped pre-parse, wrapped in try/catch (a malformed file
  returns a clean error, never crashes the handler), and its output is treated
  as UNTRUSTED — the produced markdown is NOT "safe to store"; it still passes
  render-time `rehype-sanitize` and the P3.4 accept-lane sanitize before
  becoming lesson content. NOT yet applied: docx zip-bomb decompression-ratio
  guard and XXE/entity-expansion limits on the docx XML. Acknowledged residual
  risk given the staff-only threat model and 5 MB cap; harden before this
  surface is ever opened to non-staff or the cap is raised.
- **AI dependency**: all AI-shaped features call `lib/ai/provider.ts` typed
  interface (`classifyDocument`, `structureSyllabus`, `extractQuizFromText`,
  `generateQuizlets`). `SimulatedProvider` (deterministic, canned, UI-badged
  "simulated") ships first; `AnthropicProvider` drops in behind the same
  interface only after GATE B (the owner supplies the key and says go). No
  `@anthropic-ai/*` dependency before then.
- **GATE B partial opening (the owner, 2026-07-18): the CLI-subscription lane.**
  `ClaudeCliProvider` (`lib/ai/claude-cli.ts`, `AI_PROVIDER=claude-cli`) runs
  real AI through the local `claude -p --output-format json` headless CLI on
  the owner's Claude subscription — no metered API billing. Localhost-only (the
  CLI + login exist only on the owner's machines); prod/Vercel keeps
  `AI_PROVIDER=simulated`. Anthropic auth env vars are stripped from the child
  process so the CLI can never silently fall back to API-key billing.
  Document text goes via stdin inside data markers (no shell interpolation;
  prompt-injection posture: output is parsed as strict JSON, shape-clamped,
  and still lands in the review-gated queue — nothing auto-applies). The API
  lane (`AnthropicProvider`) remains a gated stub until explicitly built.
- **Structure, don't invent (the owner, 2026-07-19):** the pipeline's job — AI
  included — is formatting EXISTING source material into the app's
  structures: classification, syllabus→stubs (each seeded with its own slice
  of the source), question extraction, comprehension checks derived from the
  reading. No lane fabricates teaching content the source doesn't contain,
  and future AI features must honor the same line. This is also why local
  preprocessing (lib/ai/preprocess.ts) works so well: restructuring needs
  signal, not the whole document.
- **Review-gating is mandatory** for anything AI-drafted: classification is a
  suggestion (per-item type override chips), acceptance is per-item
  (Accept/Skip/Accept-all), and quiz-lane output writes only through the
  existing secure path (`quiz_questions`/`quiz_options`/staff-only
  `quiz_answers`), with low-confidence rows flagged for builder review.
- **Review state is client-held** — no jobs table in v2; revisit only if
  resumable batches are requested.
- **Excerpt library**: migration 013 `course_excerpts` (number shifted during execution) (staff-only RLS, no
  student access, soft-delete branch per ADR-002).

**Consequences**:
- The app now has two route handlers; the "server actions only" convention
  (ADR-001) gains a documented exception for server-side network fetches. Future
  network-fetch-shaped operations should follow this route pattern, not a server
  action.
- Five new server-only dependencies (`@mozilla/readability`, `linkedom`,
  `turndown`, `mammoth`, `pdf-parse`) — each net-new attack surface, kept behind
  the staff gate and the sanitize posture. They are dynamic-import candidates in
  P4.4 so they don't weigh on the app's shared bundle.
- **Cost posture (real provider, as-built 2026-07-19):** ingestion is the
  AI-spend surface. Classification is one call per intake item; syllabus/quiz
  extraction one call per accepted document; quizlet/question generation one
  call per request — all user-initiated (no background jobs), so spend is
  bounded by instructor actions, not traffic. `AnthropicProvider` runs
  `claude-sonnet-5` ($3/$15 per MTok), non-streaming, `max_tokens` 8192 —
  matching the CLI lane's `--model sonnet` quality profile; a typical imported
  document costs cents (≤3 calls × a-few-thousand tokens). Preprocessing
  (digest/skeleton/regions) keeps payloads small on both lanes. Batch-style
  bulk generation, if ever added, must go through the workspace
  `batch-governor` spend gate. Selection: `AI_PROVIDER=claude-cli` (the owner's
  Mac) > explicit `simulated` > key present → `anthropic` > no key →
  simulated. Provider errors degrade the single item to a low-confidence
  card, never the whole batch.
- The URL route's TOCTOU and docx zip-bomb/XXE gaps are explicitly deferred
  residual risks (above), tied to the staff-only threat model — tracked here so
  a future scope change re-opens them deliberately.

**Alternatives Considered**:
- **Server action for URL fetch** (no new route): rejected — a `fetch` of a
  remote page returns extracted content, not `FormState`, and route handlers are
  the idiomatic home for a network operation needing the nodejs runtime, manual
  redirect control, and streamed byte counting.
- **jsdom instead of linkedom** for readability: rejected on weight — linkedom is
  substantially lighter and sufficient for Readability + turndown; turndown
  bundles its own DOM (`@mixmark-io/domino`), so no second heavy DOM is needed.
- **Block-list the private ranges only after fetch / trust `fetch`'s own DNS**:
  rejected — resolve-and-check-before-connect (plus per-redirect re-check) is the
  only posture that stops metadata-endpoint and RFC1918 SSRF; the residual TOCTOU
  gap is the narrow, documented remainder.
- **`is_correct`-style flattening of imported quizzes**: rejected — imported
  quizzes write through the existing secure `quiz_answers` path (locked decision
  5); ingestion never introduces a new quiz lane.
- **Jobs table for resumable batches**: deferred — review state is client-held;
  revisit only if the owner asks for resumable intake.

---

## Addendum (2026-07-20): serverless-limits posture for the API lane

Pre-flip hardening for running the metered lane on Vercel (branch
`fix/ingest-api-lane-limits`). The flip exposed two constraint classes the
batch design ignored: function **duration** (a 20-item batch of sequential
model calls runs minutes — past any serverless cap) and **body size** (the
classify response echoed each item's full extracted text, uncapped, against
Vercel's 4.5 MB response limit and the server-action body limit).

- **Per-item classification**: `classifyIngestBatch` (one action, whole batch)
  is replaced by `classifyIngestItem` (one action call per document; the
  client drives the loop, 3-wide). One invocation now bounds one document —
  ≤2 model calls — and a failed *call* (timeout, network) degrades that one
  card client-side, matching the existing per-item provider-error posture.
- **Lazy lane previews** (the ADR's original cost-posture TODO): classify
  computes only the *classified* lane's model-priced preview; a type override
  fetches the other lane on demand via `previewIngestLane`. Cuts per-item
  spend and latency ~⅓ (2 calls max instead of 3); reading/lesson titles stay
  pure/free.
- **Text caps**: extracted/echoed text clamps at `TEXT_CAP` (200k chars,
  matching `acceptSyllabus.sourceText`); `acceptLesson.markdown` and
  `previewIngestLane.text` carry the same zod max. Model input was already
  clamped harder (60k) at prompt build.
- **`maxDuration = 60`** on the import page segment governs all its server
  actions (Next 16: page-level config applies to actions invoked from the
  page).

File uploads were never at risk: bytes go browser→Storage, server actions read
from Storage (`readIngestFile`) — request bodies never carry file content.

---

## Addendum (2026-12-10): prod AI lane on, spend guard, worksheet lane, copyright gate

Trigger: the Piper ch. 1 import trial (`import-trial-piper-2026-12-10.html`) found
prod PDF import dead and prod AI still "simulated".

- **PDF on Vercel.** pdfjs's main-thread "fake worker" dynamic-imports its worker
  file by a computed path, which file tracing cannot see, so
  `pdfjs-dist/legacy/build/pdf.worker.mjs` was missing from the lambda.
  `lib/ingest/pdf-runtime.ts` now imports the worker with a LITERAL specifier and
  publishes it as `globalThis.pdfjsWorker` (pdfjs checks that first), and
  `next.config.ts` lists the pdfjs build dir in `outputFileTracingIncludes` for
  the import route.
- **Provider flip.** Prod: `AI_PROVIDER=anthropic` + `ANTHROPIC_API_KEY` (the owner
  family key). Preview: key only (selects the API lane). Models, per the live
  `/v1/models` list and the pricing table of 2026-12-10: `claude-sonnet-5-5`
  ($2 / $10 per MTok) for extraction, questions, worksheet and the design pass;
  `claude-haiku-5-5` ($0.10 / $0.50) for classification. Effort is set per task
  (`low` classify/extract/design, `medium` question + worksheet generation);
  thinking is left adaptive (Sonnet 5.5 rejects `thinking: disabled`) and
  bounded by effort. The "$3/$15" figure in the 2026-07-19 cost note above is
  superseded.
- **Spend guard** (`lib/ai/spend-guard.ts`, `lib/ai/meter.ts`, migration 056
  `ai_usage_log`): every AI-backed action (a) rejects source text over 150k
  chars (the model call itself clamps at 60k), (b) refuses once the tenant has
  made 400 model calls in a rolling 24 h (`AI_DAILY_CALL_CAP` overrides; counted
  through `lectern.ai_calls_last_24h()`, fails closed), and (c) writes one
  `ai_usage_log` row plus one JSON `ai-usage` log line (calls, tokens, USD).
  Polishing is capped at 30 chunks per import. Reuses the existing 60k/200k
  text caps; the simulated lane is exempt.
- **Quality fixes.** Running heads/folios are stripped per page before reflow;
  oversized design chunks split at paragraph/sentence boundaries (the old
  fixed-offset slice cut a word in half and the polish dropped a block quote's
  opening); a page break mid-sentence is re-joined; graded questions have their
  own task (8 MCQ on central claims, whole source up to 60k chars) instead of
  reusing quizlets over an 8k trim; classification returns title and author.
- **Worksheet lane.** `draftWorksheet` -> review -> `acceptWorksheet` creates an
  `assignments` row (text submission; assignments have no publish flag). The
  prompts forbid reprinting the source; `verbatimWords` rejects drafts that copy
  more than ~45 words verbatim (one corrective retry).
- **Copyright gate.** Per-item "Source is copyrighted (questions only)" toggle,
  default ON for PDFs/books. When on, Lesson accept, Reading-file accept and
  Polish are blocked in the UI and in `acceptLesson`/`acceptReading`; questions,
  quizlets and worksheets generated from the source stay available.
- **Not built (roadmap):** essay/free-response quiz question type.

---

## Addendum (2026-12-14): study-notes (condense) mode, notes-first quizzes, cutoff warning, class-video card

Trigger: a 72-minute class went Stream auto-captions -> Import tab. It worked, but
the polish lane kept the whole 40-53k-character transcript word for word, and the
single-call lanes (graded questions, worksheet) silently dropped everything past
60k characters.

- **Condense mode.** New `AiProvider.condenseChunk(chunk, preset?)`, implemented in
  all three providers (`simulated` deterministic; `anthropic` and `claude-cli` share
  `condenseChunkTask` in `lib/ai/model-tasks.ts`). The rule is *summarize, don't
  invent* (the design pass is *structure, don't invent*): keep central claims, every
  scripture reference and every view attributed to a named scholar; drop
  housekeeping, filler and repetition; fix a caption mis-hearing only when certain.
  Output is the same JSON block dialect as the design pass (validated and
  fence-defused by the shared `designBlocksToMarkdown`); output longer than its
  input is rejected, never sliced. Driven client-side like polish
  (`components/ingest/condense.ts`: `designChunks` at ~6k chars, 3-wide, one
  `condenseLessonChunk` action per chunk under spend-guard task `condense-chunk`,
  joined in order; no separate merge call). A refused/garbled chunk is left OUT and
  counted on the card, never replaced by raw transcript. The chunk cap is derived
  from `AI_MAX_INPUT_CHARS` (150k), so a 90-minute class (~80k chars, ~14 chunks)
  fits. The Import lesson card offers "Condense into study notes" next to
  "Polish the layout"; the two are mutually exclusive and Undo returns to the
  original text. Blocked for copyrighted sources, like polish.
- **Notes-first questions.** When condensed notes exist for an item, "Draft graded
  questions", "Draft quizlets" and "Draft worksheet & essay" draft from the joined
  notes instead of the raw text, so they cover the whole class.
- **Cutoff warning.** `lib/ai/limits.ts` is now the one home of `MODEL_INPUT_CHARS`
  (60k, the clamp `buildPrompt` applies in both lanes), `AI_MAX_INPUT_CHARS` (150k)
  and `TEXT_CAP` (200k). Where a single-call lane would still receive more than the
  clamp, the AI panel shows "Only the first ~N% ... will be read" instead of
  truncating silently.
- **Class-video card** (manage-lesson page, only when the lesson has
  `stream_video_uid`). `lib/video/captions.ts` (server-only Cloudflare Stream
  captions client: list, generate, fetch VTT) + `lib/ingest/vtt-to-text.ts` (pure
  VTT -> ~120-word paragraphs) + `lib/actions/class-video.ts`
  (`classVideoTranscript`, `saveStudyNotes`). Flow: button -> captions (generation
  is started if none, client polls every 15 s for up to 15 min) -> condense -> a
  preview rendered with the lesson renderer -> Save to lesson / Draft quiz from
  these notes (existing `draftGradedQuestions` + `GradedDraftReview` -> `acceptQuiz`)
  / Discard. Save is server-side and re-gated: if the lesson already has content
  (it may be published), the instructor must confirm and choose Replace or Append
  (Append adds a "Study notes" section below the existing body, read fresh from the
  DB). No deletes (ADR-002), no migration.
- **Env vars** (both optional; unset = the card shows "Class-video drafting isn't
  switched on yet"): `CF_ACCOUNT_ID` and `CF_STREAM_API_TOKEN`. The token must be a
  **Stream-scoped token only** (Stream: Edit), a different credential from the
  playback signing key (`CF_STREAM_KEY_ID` / `CF_STREAM_JWK` /
  `CF_STREAM_CUSTOMER_CODE`). Server-only; never logged.
- `scripts/stream-ingest.mjs` now also starts English caption generation once the
  video is readyToStream (best-effort, never fails the run).
