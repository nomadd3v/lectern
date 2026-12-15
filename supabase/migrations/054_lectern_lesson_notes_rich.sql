-- 054_lectern_lesson_notes_rich.sql
-- Rich-text "My notes": lesson_notes.body_json holds the Lexical editor document (bold, italic,
-- underline, per-selection font size, bullet and numbered lists). Markdown cannot carry underline
-- or sizes, and JSON (rather than stored HTML) means nothing is ever injected as markup: the
-- document is only rendered by the editor itself.
--
-- body_md stays as the plain-text projection of the same note (search, the old e2e, and the
-- source for notes written before this migration, which have body_json null and load from it).
--
-- Cap: the serialized document is limited to 200 KB (jsonb text form, ~204800 chars).
-- A new nullable column inherits the owner-only select/insert/update policies from 052 and the
-- restrictive tenant_isolation policy (row-level, no column grants), so no policy change here.
--
-- ADDITIVE ONLY: one nullable column, no default, no backfill (no table rewrite).
-- Rollback: supabase/rollback/054_lectern_lesson_notes_rich.down.sql

begin;
set local lock_timeout = '5s';

alter table lectern.lesson_notes
  add column body_json jsonb
    constraint lesson_notes_body_json_shape check (
      body_json is null
      or (jsonb_typeof(body_json) = 'object' and char_length(body_json::text) <= 204800)
    );

comment on column lectern.lesson_notes.body_json is
  'Lexical editor document for the rich-text note; null for notes saved before 054 (use body_md).';

notify pgrst, 'reload schema';
commit;
