import { expect, it } from "vitest";
import { type Sql, sandbox } from "./connection";

/** Enough rows for the planner to prefer an index by itself: 2,000 arenas, 200 of them with 60 people. */
const fill = (sql: Sql) =>
  sql.unsafe(`
    set local session_replication_role = replica;
    insert into arenas (id, organizacao_id, nome, slug)
      select md5('arena' || a)::uuid, gen_random_uuid(), 'Arena', 'volume-' || a from generate_series(1, 2000) a;
    create temp table volume on commit drop as
      select md5('arena' || a)::uuid as arena_id, md5(a || '-' || p)::uuid as id, '+55119' || (10000000 + a * 1000 + p) as telefone
      from generate_series(1, 200) a, generate_series(1, 60) p;
    insert into vinculos (arena_id, pessoa_id, conta_id, papel) select arena_id, id, id, 'aluno' from volume;
    insert into logins_telefone (arena_id, telefone, pessoa_id, conta_id) select arena_id, telefone, id, id from volume;
    analyze arenas; analyze vinculos; analyze logins_telefone;
    select set_config('app.arena_id', md5('arena7')::uuid::text, true), set_config('app.conta_id', md5('7-7')::uuid::text, true);
  `);

async function plan(sql: Sql, query: string): Promise<string> {
  const rows = await sql.unsafe<{ "QUERY PLAN": string }[]>(`explain (analyze, costs off, timing off, summary off) ${query}`);
  return rows.map((row) => row["QUERY PLAN"]).join("\n");
}

/** The body of a function, as it is in the database, with a value in place of its parameter. */
async function bodyOf(sql: Sql, name: string, parameter = "", value = ""): Promise<string> {
  const [row] = await sql<{ prosrc: string }[]>`select prosrc from pg_proc where proname = ${name}`;
  return (row?.prosrc ?? "").replace(parameter, value);
}

it("answers what every request asks through an index, with thousands of people", async () => {
  await sandbox(async (sql) => {
    await fill(sql);
    const arena = await plan(sql, await bodyOf(sql, "arena_por_slug", "p_slug", "'volume-7'"));
    const telefone = await plan(sql, await bodyOf(sql, "conta_por_telefone", "p_telefone", "'+5511910007007'"));
    const vinculos = await plan(sql, await bodyOf(sql, "meus_vinculos"));
    // What the check of role asks, as nx_app: the policy is part of the plan.
    await sql.unsafe("set local role nx_app");
    const papel = await plan(sql, "select pessoa_id from vinculos where conta_id = conta_atual() and papel = 'aluno' and situacao = 'ativo'");

    if (process.env.SHOW_PLANS) console.log(Object.entries({ arena, telefone, vinculos, papel }).map((entry) => entry.join("\n")).join("\n\n"));
    expect(arena).toMatch(/Index Scan using arenas_slug_key/);
    expect(telefone).toMatch(/Index Scan using logins_telefone_telefone/);
    expect(vinculos).toMatch(/Index Scan using vinculos_conta_ativa/);
    expect(papel).toMatch(/Index Scan using vinculos_conta_ativa/);
    for (const text of [arena, telefone, vinculos, papel]) {
      expect(text).toMatch(/actual rows=1/);
      expect(text).not.toContain("Seq Scan");
    }
  });
});
