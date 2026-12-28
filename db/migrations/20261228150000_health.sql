-- migrate:up

-- For `/api/saude`: neither role reads `schema_migrations`, and the answer is only yes or no.
-- In the closed list of db/catalog.ts, like every function.
create function migration_aplicada(p_versao text) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (select from public.schema_migrations m where m.version = p_versao)
$$;
grant execute on function migration_aplicada(text) to nx_app, nx_auth;

-- migrate:down

drop function migration_aplicada(text);
