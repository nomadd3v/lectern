-- 040_lectern_ad_attribution DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- Restores the 039 record_link_hit body and signature, drops the reporting functions and
-- the three columns. DATA LOSS: link_hits.variant, applications.source and
-- applications.heard_about values are discarded. Roll the code back first (the deployed
-- /go handler passes p_variant, which the 3-arg function would reject).
begin;
set local lock_timeout = '5s';

drop function if exists lectern.attribution_by_source(timestamptz);
drop function if exists lectern.attribution_heard_about(timestamptz);
drop function if exists lectern.record_link_hit(text, text, text, text);

create or replace function lectern.record_link_hit(
  p_slug text, p_referrer text default null, p_user_agent text default null)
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

  insert into lectern.link_hits (slug, referrer, user_agent, tenant_id)
  values (
    p_slug,
    left(p_referrer, 512),
    left(p_user_agent, 512),
    v_tenant
  );
end;
$$;

revoke all on function lectern.record_link_hit(text, text, text) from public;
grant execute on function lectern.record_link_hit(text, text, text) to anon, authenticated;

drop index if exists lectern.link_hits_slug_variant_created_idx;
alter table lectern.link_hits drop column variant;
alter table lectern.applications drop column source, drop column heard_about;

commit;
