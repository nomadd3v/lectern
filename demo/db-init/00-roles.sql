-- Local demo only. The Supabase Postgres image creates the roles and the auth schema but sets no
-- login passwords, so GoTrue and PostgREST cannot connect until we do. Throwaway credentials.
alter role authenticator       with login password 'postgres';
alter role supabase_auth_admin with login password 'postgres';
grant usage on schema public to supabase_auth_admin;
