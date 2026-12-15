-- 040_lectern_ad_attribution.sql
-- Ad attribution (ADR-018 addendum). Ties a /go/<slug>[?v=variant] visit to the
-- application it eventually produces, so the Nov-2026 Facebook/Instagram push can
-- be judged on applications and paid registrations, not just clicks.
--
--   * link_hits.variant        creative variant from ?v= (e.g. 'carousel-2')
--   * applications.source      first-touch cookie value: '<slug>' or '<slug>:<variant>'
--   * applications.heard_about self-reported answer to "How did you hear about us?"
--   * record_link_hit gains p_variant (039's tenant logic preserved exactly)
--   * attribution_by_source / attribution_heard_about: admin-only reporting
--     (SECURITY INVOKER, so RLS incl. the 039 tenant policies applies to every row).
--
-- ADR-002 posture: no new tables. No DELETE policy or grant is added anywhere;
-- the existing revokes on link_hits / applications are untouched.
--
-- Deploy order: apply this migration BEFORE merging the code. The new
-- record_link_hit keeps p_variant optional, so the currently deployed 3-arg
-- caller keeps working in between. Rollback: supabase/rollback/040_*.down.sql.

alter table lectern.link_hits
  add column variant text
    constraint link_hits_variant_check
    check (variant is null or variant ~ '^[a-z0-9-]{1,32}$');

alter table lectern.applications
  add column source text
    constraint applications_source_check
    check (source is null or (char_length(source) <= 64 and source ~ '^[a-z0-9:-]+$')),
  add column heard_about text
    constraint applications_heard_about_check
    check (heard_about is null or heard_about in
      ('facebook_instagram', 'google', 'church_service', 'friend_family', 'mark_substack', 'other'));

-- Attribution queries read hits by (slug, variant) over a time window.
create index link_hits_slug_variant_created_idx
  on lectern.link_hits (slug, variant, created_at desc)
  where deleted_at is null;

-- ── record_link_hit: add p_variant ───────────────────────────────────────────
-- Drop the 3-arg signature first: create-or-replace with a new arg list would leave
-- an overload and make named-arg calls ambiguous in PostgREST.
drop function lectern.record_link_hit(text, text, text);

create or replace function lectern.record_link_hit(
  p_slug text, p_referrer text default null, p_user_agent text default null,
  p_variant text default null)
returns void language plpgsql security definer set search_path = 'lectern', 'public' as $$
declare
  v_tenant uuid := lectern.request_tenant_id();
begin
  if p_slug is null or char_length(p_slug) = 0 or char_length(p_slug) > 64 then
    return;
  end if;
  if v_tenant is null then
    return;
  end if;

  insert into lectern.link_hits (slug, referrer, user_agent, tenant_id, variant)
  values (
    p_slug,
    left(p_referrer, 512),
    left(p_user_agent, 512),
    v_tenant,
    -- A malformed variant is dropped, never allowed to fail the insert (and so
    -- the visitor's redirect): the table CHECK would otherwise raise.
    case when p_variant ~ '^[a-z0-9-]{1,32}$' then p_variant else null end
  );
end;
$$;

revoke all on function lectern.record_link_hit(text, text, text, text) from public;
grant execute on function lectern.record_link_hit(text, text, text, text)
  to anon, authenticated;

-- ── reporting (admin only, RLS-enforced) ─────────────────────────────────────
-- SECURITY INVOKER on purpose: link_hits SELECT is admin-only and every table has
-- the 039 tenant_isolation policy, so another tenant's rows can never be counted.
-- The is_admin() predicate additionally makes a non-admin get zero rows (a student
-- could otherwise see counts built from their own application row).
--
-- Window: link hits by created_at; applications by submitted_at (drafts are not
-- applications). Payment columns count APPLICANTS who paid at any time, i.e. the
-- cohort of applications submitted in the window, not payments dated in it.
create or replace function lectern.attribution_by_source(p_since timestamptz default null)
returns table (
  source text, hits bigint, applications bigint, accepted bigint,
  paid_registration bigint, paid_course bigint)
language sql stable security invoker set search_path = '' as $$
  with h as (
    select l.slug || coalesce(':' || l.variant, '') as source, count(*) as hits
    from lectern.link_hits l
    where l.deleted_at is null and (p_since is null or l.created_at >= p_since)
    group by 1
  ), a as (
    select ap.source,
           count(*) as applications,
           count(*) filter (where ap.status = 'accepted') as accepted,
           count(*) filter (where exists (
             select 1 from lectern.registration_payments rp
             where rp.student_id = ap.user_id and rp.kind = 'registration'
               and rp.status = 'paid' and rp.deleted_at is null)) as paid_registration,
           count(*) filter (where exists (
             select 1 from lectern.registration_payments rp
             where rp.student_id = ap.user_id and rp.kind = 'course'
               and rp.status = 'paid' and rp.deleted_at is null)) as paid_course
    from lectern.applications ap
    where ap.deleted_at is null and ap.submitted_at is not null
      and (p_since is null or ap.submitted_at >= p_since)
    group by ap.source
  )
  select coalesce(h.source, a.source), coalesce(h.hits, 0), coalesce(a.applications, 0),
         coalesce(a.accepted, 0), coalesce(a.paid_registration, 0), coalesce(a.paid_course, 0)
  from h full join a on a.source = h.source
  where lectern.is_admin()
$$;

create or replace function lectern.attribution_heard_about(p_since timestamptz default null)
returns table (heard_about text, applications bigint)
language sql stable security invoker set search_path = '' as $$
  select ap.heard_about, count(*)
  from lectern.applications ap
  where ap.deleted_at is null and ap.submitted_at is not null
    and (p_since is null or ap.submitted_at >= p_since)
    and lectern.is_admin()
  group by ap.heard_about
$$;

revoke all on function lectern.attribution_by_source(timestamptz) from public;
revoke all on function lectern.attribution_heard_about(timestamptz) from public;
grant execute on function lectern.attribution_by_source(timestamptz) to authenticated;
grant execute on function lectern.attribution_heard_about(timestamptz) to authenticated;
