-- 022_lectern_managed_pages_public_read.sql
-- Managed content now covers CUSTOMER-FACING pages (/apply — ADR-011's public
-- dispatcher), so the HEAD content map must be readable by signed-out
-- visitors: it IS the public page copy. 021's is_member() read predicate was
-- copied from seminary_pages (a members-only surface) and would silently serve
-- anonymous visitors the hardcoded defaults instead of the client's edits.
--
-- Writes are untouched (admin-only INSERT/UPDATE), and managed_page_versions
-- stays admin-only for both read and append — only the published HEAD widens.

drop policy managed_pages_select on lectern.managed_pages;
create policy managed_pages_select on lectern.managed_pages for select
  using (true);

-- RLS policy alone is not enough for signed-out visitors: 001's default
-- privileges grant table access to `authenticated` only, so `anon` needs an
-- explicit SELECT grant on top of the open policy (verified live:
-- has_table_privilege('anon', …, 'select') was false and /apply silently fell
-- back to hardcoded defaults). Re-runnable: drop/create + grant are idempotent.
grant select on lectern.managed_pages to anon;
