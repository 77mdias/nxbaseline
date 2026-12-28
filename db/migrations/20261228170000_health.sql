-- migrate:up

-- For `/api/saude`: neither role reads `schema_migrations`, and the answer is only yes or no. All of them and not just
-- the last one, because a pull request with an older migration may be merged later.
-- In the closed list of db/catalog.ts, like every function.
create function tem_migrations(p_versoes text[]) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select not exists (
    select from unnest(p_versoes) v (versao)
    where not exists (select from public.schema_migrations m where m.version = v.versao)
  )
$$;
grant execute on function tem_migrations(text[]) to nx_app, nx_auth;

-- migrate:down

drop function tem_migrations(text[]);
