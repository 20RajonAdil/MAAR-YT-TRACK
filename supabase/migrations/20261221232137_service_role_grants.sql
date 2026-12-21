-- Edge Functions use the service_role key. Newer Supabase projects no longer grant table privileges to it
-- automatically, so grant them explicitly. service_role bypasses RLS, which is why these tables are only ever
-- written from server-side functions. Idempotent, so it is harmless on projects that already have the grants.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
