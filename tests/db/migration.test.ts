import { readdirSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, expect, it } from "vitest";
import { seed } from "../../db/seed/index.ts";
import { createDatabase, dbmate, dropDatabase } from "./scratch";

const name = `nx_volta_${process.pid}`;
let url: string;
let client: postgres.Sql;
beforeAll(async () => {
  url = await createDatabase(name);
  client = postgres(url, { max: 1, onnotice: () => {} });
});
afterAll(async () => {
  await client.end();
  await dropDatabase(name);
}, 30_000);

/** Everything a migration may leave in the schema, in words. */
async function describeSchema(): Promise<string[]> {
  const rows = await client<{ line: string }[]>`
    with tables as (select * from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname <> 'schema_migrations')
    select 'table ' || relname || ' rls=' || relrowsecurity || relforcerowsecurity || ' ' || coalesce(relacl::text, '') as line from tables
    union all select 'column ' || t.relname || '.' || attname || ' ' || format_type(atttypid, atttypmod) || ' ' || attnotnull
      || ' ' || coalesce(pg_get_expr(adbin, adrelid), '') || ' ' || coalesce(attacl::text, '')
      from pg_attribute join tables t on t.oid = attrelid left join pg_attrdef on adrelid = attrelid and adnum = attnum where attnum > 0
    union all select 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
      from pg_constraint where conrelid in (select oid from tables)
    union all select indexdef from pg_indexes where schemaname = 'public' and tablename <> 'schema_migrations'
    union all select 'policy ' || tablename || ' ' || policyname || ' ' || roles::text || cmd || coalesce(qual, '') || coalesce(with_check, '') from pg_policies
    union all select pg_get_triggerdef(oid) from pg_trigger where tgrelid in (select oid from tables) and not tgisinternal
    union all select pg_get_functiondef(oid) || ' ' || coalesce(proacl::text, '') from pg_proc where pronamespace = 'public'::regnamespace
    order by 1`;
  return rows.map(({ line }) => line);
}

const temporary = async () =>
  (await client<{ allowed: boolean }[]>`select has_database_privilege('public', current_database(), 'temporary') as allowed`)[0]?.allowed;

const later = readdirSync("db/migrations").length - 1;

it("goes up, down and up again to the same schema, on a server that already has the roles", async () => {
  dbmate("db:migrate", url);
  const first = await describeSchema();
  expect(first.length).toBeGreaterThan(100);
  expect(await temporary()).toBe(false);

  // All but the oldest, which only sets who executes new functions.
  for (let index = 0; index < later; index++) dbmate("db:rollback", url);
  expect(await describeSchema()).toEqual([]);
  expect(await temporary()).toBe(true);

  dbmate("db:migrate", url);
  expect(await describeSchema()).toEqual(first);
}, 30_000);

it("gets the examples once, with every role and both kinds of account", async () => {
  expect(await seed(url)).toBe(true);
  expect(await seed(url)).toBe(false);
  const [found] = await client`
    select (select count(*)::int from arenas) as arenas,
      (select array_agg(distinct papel order by papel) from vinculos) as papeis,
      (select array_agg(distinct "emailVerified" order by "emailVerified") from "user") as confirmados,
      (select count(*)::int from responsaveis) as responsaveis`;
  expect(found).toEqual({
    arenas: 2,
    papeis: ["aluno", "gestor", "professor", "responsavel", "socio"],
    confirmados: [false, true],
    responsaveis: 1,
  });
});

it("refuses another machine, and a database with arenas that are not examples", async () => {
  await expect(seed("postgres://someone@db.example.com/producao")).rejects.toThrow("Só roda no banco local");
  await client`truncate organizacoes, "user" cascade`;
  await client`insert into organizacoes (id, nome, plano, limite_unidades) values ('00000000-0000-4000-8000-0000000000ff', 'Real', 'pro', 1)`;
  await client`insert into arenas (organizacao_id, nome, slug) values ('00000000-0000-4000-8000-0000000000ff', 'Real', 'real')`;
  await expect(seed(url)).rejects.toThrow("Nada mudou");
  expect(await client`select from arenas`).toHaveLength(1);
});
