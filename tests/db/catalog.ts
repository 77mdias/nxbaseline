import type { Sql } from "./connection";

/** Closed list of tables that serve every arena. Any other table must have `arena_id`. */
const GLOBAL_TABLES = [
  "user",
  "session",
  "account",
  "verification",
  "twoFactor",
  "tentativas_login",
  "registros_acesso",
  "organizacoes",
  "arenas",
  "eventos_site",
  "pedidos_demo",
  "assinaturas_nexa",
  "schema_migrations",
];

/** History: the app adds rows and never changes or erases them. */
const INSERT_ONLY_TABLES = ["caixa", "comissoes", "aceites", "auditoria", "exclusoes"];

/** Roles the app connects with. */
const APP_ROLES = ["nx_app", "nx_auth", "nx_nexa"];

/**
 * Reads the Postgres catalog and says, in words, which isolation rules a schema breaks. It checks only
 * what exists: while there is no `nx_app` role, the rules about it find nothing.
 * shortcut: a policy only has to mention `arena_atual()`; whether it isolates is for the tests with two arenas.
 */
export async function catalogViolations(sql: Sql, schema: string): Promise<string[]> {
  const rows = await sql<{ violation: string }[]>`
    with tables as (
      select c.oid, c.relname as name, c.relrowsecurity and c.relforcerowsecurity as forced, c.relowner as owner,
             exists (select from pg_attribute a
                     where a.attrelid = c.oid and a.attname = 'arena_id' and not a.attisdropped) as of_arena
      from pg_class c
      where c.relnamespace = ${schema}::regnamespace and c.relkind in ('r', 'p')
    ),
    app as (select oid from pg_roles where rolname = 'nx_app')

    select name || ': tem arena_id sem RLS forçada' as violation
    from tables where of_arena and not forced

    union all
    select name || ': sem arena_id e fora da lista de tabelas globais'
    from tables where not of_arena and name <> all (${GLOBAL_TABLES})

    union all
    select name || ': nx_app tem acesso direto a tabela global'
    from tables, app
    where not of_arena and (
      has_any_column_privilege(app.oid, tables.oid, 'insert, update, references')
      or has_table_privilege(app.oid, tables.oid, 'delete, trigger')
      -- The one exception: the row of its own arena, which only RLS can single out.
      or (has_any_column_privilege(app.oid, tables.oid, 'select') and not (name = 'arenas' and forced))
    )

    union all
    select name || ': nx_app pode truncar, e truncate ignora a RLS'
    from tables, app where has_table_privilege(app.oid, tables.oid, 'truncate')

    union all
    select c.relname || ': a visão lê com o dono e ignora a RLS'
    from pg_class c
    where c.relnamespace = ${schema}::regnamespace and (
      c.relkind = 'm' or (c.relkind = 'v' and not coalesce(c.reloptions, '{}') && '{security_invoker=true,security_invoker=on}')
    )

    union all
    select tables.name || ': a política ' || p.polname || ' não confere a arena'
    from pg_policy p
    join tables on tables.oid = p.polrelid
    where p.polpermissive and exists (
      -- Without its own check, a write uses the read expression; without any, the policy lets everything through.
      select from (values (pg_get_expr(p.polqual, p.polrelid)), (pg_get_expr(p.polwithcheck, p.polrelid))) e (expression)
      where e.expression not like '%arena_atual()%' or (p.polqual is null and p.polwithcheck is null)
    )

    union all
    select name || ': nx_app altera ou apaga em tabela só de inclusão'
    from tables, app
    where name = any (${INSERT_ONLY_TABLES}) and (
      has_any_column_privilege(app.oid, tables.oid, 'update')
      or has_table_privilege(app.oid, tables.oid, 'delete')
    )

    union all
    select rolname || ': papel do app ignora a RLS'
    from pg_roles where rolname = any (${APP_ROLES}) and (rolbypassrls or rolsuper)

    union all
    select name || ': pertence a ' || r.rolname
    from tables join pg_roles r on r.rolname = any (${APP_ROLES}) and pg_has_role(r.oid, tables.owner, 'member')

    union all
    select child.name || ': chave estrangeira ' || k.conname || ' sem arena_id'
    from pg_constraint k
    join tables child on child.oid = k.conrelid
    join tables parent on parent.oid = k.confrelid
    where k.contype = 'f' and child.of_arena and parent.of_arena and not exists (
      select from unnest(k.conkey, k.confkey) as pair (child_column, parent_column)
      join pg_attribute c on c.attrelid = k.conrelid and c.attnum = pair.child_column and c.attname = 'arena_id'
      join pg_attribute p on p.attrelid = k.confrelid and p.attnum = pair.parent_column and p.attname = 'arena_id'
    )
    order by 1
  `;
  return rows.map(({ violation }) => violation);
}
