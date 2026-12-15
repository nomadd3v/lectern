-- 024_lectern_link_hits.sql
-- Countable short links (ADR-018). Printed/QR entry points live at /go/<slug>
-- and redirect to a real page; each visit lands one row here so we can tell a
-- flyer QR from a slide QR from a website link without a third-party shortener.
--
-- The visitor is ANONYMOUS — they haven't signed in yet, that's the whole point.
-- So there is no INSERT policy: writes go exclusively through the
-- security-definer `record_link_hit` RPC (same shape as submit_quiz_attempt),
-- which pins the columns it writes and can be granted to `anon`. Reads are
-- admin-only; the table records visitor metadata and is nobody else's business.
--
-- ADR-002 posture: no in-app hard delete. No DELETE policy, DELETE revoked from
-- `authenticated`; `deleted_at` supports console-only cleanup. No soft_delete
-- RPC branch — nothing in-app deletes hits (mirrors 018/019).

create table lectern.link_hits (
  id uuid primary key default gen_random_uuid(),
  -- The /go/<slug> that was visited. Not FK'd — slugs are defined in app code
  -- (lib/tracked-links.ts) so adding a campaign is a one-file change, and we
  -- still want the row if a slug is later retired from that map.
  slug text not null check (char_length(slug) between 1 and 64),
  referrer text,
  user_agent text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index link_hits_slug_created_idx
  on lectern.link_hits (slug, created_at desc)
  where deleted_at is null;

alter table lectern.link_hits enable row level security;

-- SELECT: admins only.
create policy link_hits_select on lectern.link_hits
  for select using (lectern.is_admin() and deleted_at is null);

-- No INSERT policy (RPC only), no UPDATE policy, no DELETE policy (ADR-002).
revoke delete on lectern.link_hits from authenticated;

/**
 * Record one visit to a tracked link. Security definer so an anonymous visitor
 * can write a hit without the table granting anon any direct INSERT. Inputs are
 * length-clamped here rather than trusted from the caller.
 */
create or replace function lectern.record_link_hit(
  p_slug text,
  p_referrer text default null,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = lectern, public
as $$
begin
  if p_slug is null or char_length(p_slug) = 0 or char_length(p_slug) > 64 then
    return;
  end if;

  insert into lectern.link_hits (slug, referrer, user_agent)
  values (
    p_slug,
    left(p_referrer, 512),
    left(p_user_agent, 512)
  );
end;
$$;

revoke all on function lectern.record_link_hit(text, text, text) from public;
grant execute on function lectern.record_link_hit(text, text, text)
  to anon, authenticated;
