-- The image ships the legacy auth.uid() (per-claim GUC); PostgREST v12+ exposes one request.jwt.claims JSON GUC.
\c postgres supabase_admin
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
