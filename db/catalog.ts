import type postgres from "postgres";

/** Closed list of tables that serve every arena. Any other table must have `arena_id`. */
const GLOBAL_TABLES = [
  "user",
  "session",
  "account",
  "verification",
  "twoFactor",
  "tentativas_login",
  "registros_acesso",
  "registros_nexa",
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
 * Global tables that the sign-in and Nexa roles reach only through functions: the ones that speak of the arenas, and the one
 * that says which account of Nexa did what, which nobody but the owner reads.
 */
const ONLY_THROUGH_FUNCTIONS = ["arenas", "organizacoes", "registros_nexa"];

/** Closed list of functions, with the only roles that may execute each one. All but the first five run as the owner. */
const FUNCTIONS: Record<string, string[]> = {
  "arena_atual()": ["nx_app"],
  "conta_atual()": ["nx_app"],
  "recusar_alteracao()": [],
  "conferir_vinculo_do_app()": [],
  "conta_da_nexa()": [],
  "conferir_conta_do_vinculo()": [],
  "marcar_primeiro_gestor()": [],
  "arena_por_slug(text)": ["nx_app", "nx_auth"],
  "tem_migrations(text[])": ["nx_app", "nx_auth"],
  "preparar_provisoria(uuid, text)": ["nx_app"],
  "anular_provisorias_de(uuid)": ["nx_app"],
  "gestores_da_arena()": ["nx_app"],
  "meus_vinculos()": ["nx_auth"],
  "conta_por_telefone(text)": ["nx_auth"],
  "ver_convite(text)": ["nx_auth"],
  "aceitar_convite(text, text, boolean, boolean, inet)": ["nx_auth"],
  "descartar_registros_acesso()": ["nx_auth"],
  "registrar_troca_email(uuid, text)": ["nx_nexa"],
  "listar_arenas()": ["nx_nexa"],
  "cadastrar_arena(uuid, text, text, text, text, text, text, text)": ["nx_nexa"],
  "corrigir_arena(uuid, text, text, text)": ["nx_nexa"],
  "convidar_primeiro_gestor(uuid, text, text, text)": ["nx_nexa"],
};

/**
 * Reads the Postgres catalog and says, in words, which isolation rules a schema breaks. The tests and every deploy
 * run it, because a permission given by hand after the migrations would go unnoticed. It checks only what exists:
 * while there is no `nx_app` role, the rules about it find nothing.
 * shortcut: a policy only has to mention `arena_atual()`; whether it isolates is for the tests with two arenas.
 */
export async function catalogViolations(sql: postgres.ISql, schema: string): Promise<string[]> {
  const allowed = Object.entries(FUNCTIONS).map(([signature, roles]) => ({ signature, roles }));
  const rows = await sql<{ violation: string }[]>`
    with functions as (
      select p.oid, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as signature, p.prosqlbody is not null as names_resolved,
             p.prosecdef as as_owner, p.proowner as owner,
             -- Not an empty path: with it, types come first from the temporary schema, which is of whoever calls.
             coalesce(p.proconfig, '{}') @> array['search_path=pg_catalog, pg_temp'] as fixed_path
      from pg_proc p where p.pronamespace = ${schema}::regnamespace
    ),
    allowed as (select * from jsonb_to_recordset(${sql.json(allowed)}) as a (signature text, roles text[])),
    tables as (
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
    select name || ': ' || r.rolname || ' tem acesso direto a tabela que só alcança por função'
    from tables join pg_roles r on r.rolname in ('nx_auth', 'nx_nexa')
    where (of_arena or name = any (${ONLY_THROUGH_FUNCTIONS})) and (
      has_any_column_privilege(r.oid, tables.oid, 'select, insert, update, references')
      or has_table_privilege(r.oid, tables.oid, 'delete, truncate, trigger')
    )

    union all
    select signature || ': função fora da lista fechada'
    from functions where signature not in (select allowed.signature from allowed)

    union all
    -- A body written with "return" instead of a string had its names resolved when it was created.
    select signature || ': sem search_path = pg_catalog, pg_temp'
    from functions where not fixed_path and (as_owner or not names_resolved)

    union all
    select rolname || ': pode criar no banco, nem que seja temporário'
    from pg_roles r where rolname = any (${APP_ROLES}) and (
      rolcreatedb or rolcreaterole or has_database_privilege(oid, current_database(), 'temporary, create')
      or exists (select from pg_namespace n where has_schema_privilege(r.oid, n.oid, 'create'))
    )

    union all
    -- 'public' stands for everyone, and every role would show up with it.
    select functions.signature || ': ' || r.name || ' pode executar'
    from functions
    join (select oid, rolname::text as name from pg_roles where rolname = any (${APP_ROLES}) union all select 0, 'public') r
      on has_function_privilege(r.oid, functions.oid, 'execute')
    left join allowed on allowed.signature = functions.signature
    where r.name <> all (coalesce(allowed.roles, '{}'))

    union all
    select rolname || ': papel do app ignora a RLS'
    from pg_roles where rolname = any (${APP_ROLES}) and (rolbypassrls or rolsuper or rolreplication)

    union all
    -- Only nx_auth reaches it, with "set local role". Signing in with it would skip the session and the second factor.
    select rolname || ': pode fazer login'
    from pg_roles where rolname = 'nx_nexa' and rolcanlogin

    union all
    -- Whoever belongs to another role can become it, with all it reaches: the owner, or the group of a cloud provider.
    select r.rolname || ': faz parte de outro papel'
    from pg_auth_members m
    join pg_roles r on r.oid = m.member and r.rolname = any (${APP_ROLES})
    join pg_roles g on g.oid = m.roleid
    where not (r.rolname = 'nx_auth' and g.rolname = 'nx_nexa' and not m.admin_option)

    union all
    -- The functions read across arenas as the owner, and the forced RLS applies to the owner too. Says no name: logs are public.
    select 'dono do banco: sem BYPASSRLS'
    where exists (
      select from pg_roles where not rolbypassrls and not rolsuper
        and (rolname = current_user or oid in (select owner from tables union select owner from functions where as_owner))
    )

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
