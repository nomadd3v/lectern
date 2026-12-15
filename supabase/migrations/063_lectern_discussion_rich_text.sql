-- 063_lectern_discussion_rich_text.sql
-- Rich-text discussions: body_json holds the sanitized Lexical document (bold, italic, underline,
-- per-selection font size, bullet and numbered lists) for threads and replies. body_md stays as
-- the plain-text projection derived server-side from the same document (previews, notifications,
-- search, edit flows) and as the source for posts written before this migration (body_json null,
-- rendered as markdown exactly as before).
--
-- Posts are read by other users, so the app validates the document in the server action
-- (lib/rich-text.ts: node allow-list, format bits, font-size whitelist) and renders it as React
-- elements, never HTML. The check below is a coarse DB backstop only (object, <= 100 KB).
--
-- New nullable columns inherit the existing row-level policies (author insert, course-scoped
-- select, soft-delete RPC) and the restrictive tenant_isolation policy; there are no column
-- grants, so no policy change here.
--
-- ADDITIVE ONLY: nullable columns, no default, no backfill (no table rewrite).
-- Rollback: supabase/rollback/063_lectern_discussion_rich_text.down.sql

begin;
set local lock_timeout = '5s';

alter table lectern.discussion_threads
  add column body_json jsonb
    constraint discussion_threads_body_json_shape check (
      body_json is null
      or (jsonb_typeof(body_json) = 'object' and char_length(body_json::text) <= 102400)
    );

alter table lectern.discussion_replies
  add column body_json jsonb
    constraint discussion_replies_body_json_shape check (
      body_json is null
      or (jsonb_typeof(body_json) = 'object' and char_length(body_json::text) <= 102400)
    );

comment on column lectern.discussion_threads.body_json is
  'Sanitized Lexical document for the rich-text post; null for posts saved before 063 (use body_md).';
comment on column lectern.discussion_replies.body_json is
  'Sanitized Lexical document for the rich-text reply; null for replies saved before 063 (use body_md).';

notify pgrst, 'reload schema';
commit;
