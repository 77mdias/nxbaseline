import { expect, it } from "vitest";
import { catalogViolations } from "../../db/catalog";
import { sandbox } from "./connection";

it("finds no broken rule in the real schema", async () => {
  await sandbox(async (sql) => expect(await catalogViolations(sql, "public")).toEqual([]));
});

const CONTEXT = `
  create schema prova;
  grant usage on schema prova to nx_app;
  create function prova.arena_atual() returns uuid language sql stable
    return nullif(current_setting('app.arena_id', true), '')::uuid;
  grant execute on function prova.arena_atual() to nx_app;
`;

it("accepts a schema that follows the rules", async () => {
  await sandbox(async (sql) => {
    await sql.unsafe(`${CONTEXT}
      create table prova.arenas (id uuid primary key);
      create table prova.pessoas (arena_id uuid references prova.arenas, id uuid, primary key (arena_id, id));
      create table prova.caixa (
        arena_id uuid, id uuid, pessoa_id uuid, primary key (arena_id, id),
        foreign key (arena_id, pessoa_id) references prova.pessoas (arena_id, id)
      );
      alter table prova.arenas enable row level security, force row level security;
      alter table prova.pessoas enable row level security, force row level security;
      alter table prova.caixa enable row level security, force row level security;
      create policy arena on prova.arenas to nx_app using (id = (select prova.arena_atual()));
      create policy arena on prova.pessoas to nx_app
        using (arena_id = (select prova.arena_atual())) with check (arena_id = (select prova.arena_atual()));
      create policy inclui on prova.caixa for insert to nx_app with check (arena_id = (select prova.arena_atual()));
      create view prova.nomes with (security_invoker = true) as select id from prova.pessoas;
      grant select on prova.arenas, prova.nomes to nx_app;
      grant select, insert, update, delete on prova.pessoas to nx_app;
      grant select, insert on prova.caixa to nx_app;
    `);
    expect(await catalogViolations(sql, "prova")).toEqual([]);
  });
});

it("catches each broken rule", async () => {
  await sandbox(async (sql) => {
    await sql.unsafe(`${CONTEXT}
      create table prova.pessoas (arena_id uuid, id uuid unique, primary key (arena_id, id));
      alter table prova.pessoas enable row level security;
      create table prova.contatos (id uuid primary key);
      create table prova.arenas (id uuid primary key);
      grant select on prova.arenas to nx_app;
      create table prova."user" (id uuid primary key, email text);
      grant update (email) on prova."user" to nx_app;
      create table prova.caixa (arena_id uuid, id uuid, pessoa_id uuid references prova.pessoas (id));
      alter table prova.caixa enable row level security, force row level security;
      grant update (id) on prova.caixa to nx_app;
      create table prova.turmas (arena_id uuid, id uuid);
      alter table prova.turmas enable row level security, force row level security;
      alter table prova.turmas owner to nx_app;
      alter role nx_app bypassrls;
      create table prova.quadras (arena_id uuid, id uuid);
      alter table prova.quadras enable row level security, force row level security;
      create policy aberta on prova.quadras to nx_app using (true);
      create policy metade on prova.quadras to nx_app using (arena_id = (select prova.arena_atual())) with check (true);
      create policy vazia on prova.quadras to nx_app;
      grant truncate on prova.quadras to nx_app;
      create view prova.lista as select * from prova.quadras;
      create materialized view prova.resumo as select count(*) from prova.quadras;
      grant select on prova.quadras to nx_auth;
      grant insert (id) on prova.arenas to nx_nexa;
      create table prova.registros_nexa (id uuid primary key);
      grant select on prova.registros_nexa to nx_auth;
      grant insert (id) on prova.registros_nexa to nx_nexa;
      grant update (id) on prova.registros_nexa to nx_app;
      create function prova.ver_tudo() returns bigint language sql security definer as 'select count(*) from prova.quadras';
      grant execute on function prova.ver_tudo() to public;
      create function prova.listar_arenas() returns bigint language sql security definer set search_path = '' as 'select 1';
      grant execute on function prova.listar_arenas() to nx_auth, nx_nexa;
      do $$ begin execute format('grant temporary on database %I to nx_nexa', current_database()); end $$;
      grant create on schema prova to nx_auth;
      create function prova.arena_por_slug(text) returns bigint language sql security definer return 1;
      create role grupo_de_prova;
      alter role nx_nexa login;
      grant grupo_de_prova to nx_app;
      grant nx_nexa to nx_auth with admin option;
      alter table prova.contatos owner to grupo_de_prova;
    `);
    expect(await catalogViolations(sql, "prova")).toEqual([
      "arena_por_slug(text): sem search_path = pg_catalog, pg_temp",
      "arenas: nx_app tem acesso direto a tabela global",
      "arenas: nx_nexa tem acesso direto a tabela que só alcança por função",
      "caixa: chave estrangeira caixa_pessoa_id_fkey sem arena_id",
      "caixa: nx_app altera ou apaga em tabela só de inclusão",
      "contatos: nx_app pode truncar, e truncate ignora a RLS",
      "contatos: nx_app tem acesso direto a tabela global",
      "contatos: pertence a nx_app",
      "contatos: sem arena_id e fora da lista de tabelas globais",
      "dono do banco: sem BYPASSRLS",
      "lista: a visão lê com o dono e ignora a RLS",
      "listar_arenas(): nx_auth pode executar",
      "listar_arenas(): sem search_path = pg_catalog, pg_temp",
      "nx_app: faz parte de outro papel",
      "nx_app: papel do app ignora a RLS",
      "nx_auth: faz parte de outro papel",
      "nx_auth: pode criar no banco, nem que seja temporário",
      "nx_nexa: pode criar no banco, nem que seja temporário",
      "nx_nexa: pode fazer login",
      "pessoas: tem arena_id sem RLS forçada",
      "quadras: a política aberta não confere a arena",
      "quadras: a política metade não confere a arena",
      "quadras: a política vazia não confere a arena",
      "quadras: nx_app pode truncar, e truncate ignora a RLS",
      "quadras: nx_auth tem acesso direto a tabela que só alcança por função",
      "registros_nexa: nx_app tem acesso direto a tabela global",
      "registros_nexa: nx_auth tem acesso direto a tabela que só alcança por função",
      "registros_nexa: nx_nexa tem acesso direto a tabela que só alcança por função",
      "resumo: a visão lê com o dono e ignora a RLS",
      "turmas: nx_app pode truncar, e truncate ignora a RLS",
      "turmas: pertence a nx_app",
      "user: nx_app tem acesso direto a tabela global",
      "ver_tudo(): função fora da lista fechada",
      "ver_tudo(): nx_app pode executar",
      "ver_tudo(): nx_auth pode executar",
      "ver_tudo(): nx_nexa pode executar",
      "ver_tudo(): public pode executar",
      "ver_tudo(): sem search_path = pg_catalog, pg_temp",
    ]);
  });
});

it("undoes what it creates", async () => {
  await sandbox(async (sql) => {
    expect(await sql`select from pg_namespace where nspname = 'prova'`).toHaveLength(0);
  });
});
