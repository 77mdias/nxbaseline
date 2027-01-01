import { randomUUID } from "node:crypto";
import { eq, getTableName, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withContext, withDb } from "@/server/db";
import * as schema from "@/server/db/schema";
import { asApp, asAuth, hyperdrive, sandbox } from "./connection";
import { makeArena, makeInvite, makeMember, makePerson, only, owner, somePhone } from "./fixtures";

const DENIED = { cause: { code: "42501" } };

const { user, session, account, verification, twoFactor, tentativas_login, registros_acesso, registros_nexa, organizacoes } = schema;
const globals = [user, session, account, verification, twoFactor, tentativas_login, registros_acesso, registros_nexa, organizacoes];
const { pessoas, vinculos, logins_telefone, convites, responsaveis, aceites, auditoria } = schema;
const ofArena = [pessoas, vinculos, logins_telefone, convites, responsaveis, aceites, auditoria];

/** An arena with at least one row in every table. */
async function fullArena() {
  const arena = await makeArena();
  const telefone = somePhone();
  const { pessoa, conta } = await makeMember(arena, "gestor", undefined, telefone);
  await makeInvite(arena, await makePerson(arena));
  const menor = only(await owner<{ id: string }[]>`
    insert into pessoas (arena_id, nome, maior_de_idade, nascimento) values (${arena.id}, 'Menor', false, '2015-01-01') returning id
  `);
  await owner`insert into responsaveis (arena_id, menor_id, responsavel_id, parentesco) values (${arena.id}, ${menor.id}, ${pessoa}, 'pai')`;
  await owner`insert into aceites (arena_id, quem_id, documento, versao, canal) values (${arena.id}, ${pessoa}, 'termos_de_uso', 'v1', 'enviado_pelo_sistema')`;
  await owner`insert into auditoria (arena_id, quem_id, acao, entidade) values (${arena.id}, ${pessoa}, 'teste', 'pessoas')`;
  return { ...arena, pessoa, conta, telefone };
}

let a: Awaited<ReturnType<typeof fullArena>>;
let b: Awaited<ReturnType<typeof fullArena>>;
beforeAll(async () => {
  a = await fullArena();
  b = await fullArena();
});

describe("connection of the app", () => {
  it.each(["nx_app", "nx_auth"] as const)("is %s, whom the RLS holds", async (role) => {
    const connect = role === "nx_app" ? asApp : asAuth;
    const rows = await connect({}, (tx) =>
      tx.execute(sql`select rolname, rolsuper or rolbypassrls as free from pg_roles where rolname = session_user and rolname = current_user`),
    );
    expect([...rows]).toEqual([{ rolname: role, free: false }]);
  });
});

describe("nx_app", () => {
  it.each([schema.arenas, ...ofArena].map((table) => [getTableName(table), table] as const))(
    "reads nothing of %s without a context",
    async (_name, table) => {
      expect(await asApp({}, (tx) => tx.select().from(table))).toEqual([]);
      expect((await asApp({ arenaId: a.id }, (tx) => tx.select().from(table))).length).toBeGreaterThan(0);
    },
  );

  it("sees only the arena of each context on the same connection", async () => {
    await withDb({ ...hyperdrive("nx_app") }, async (db) => {
      for (const arena of [a, b, a]) {
        const seen = await withContext(db, { arenaId: arena.id }, async (tx) => ({
          arenas: (await tx.select().from(schema.arenas)).map(({ id }) => id),
          others: (await Promise.all(ofArena.map((table) => tx.select({ arena_id: table.arena_id }).from(table)))).flat(),
        }));
        expect(seen.arenas).toEqual([arena.id]);
        expect(new Set(seen.others.map(({ arena_id }) => arena_id))).toEqual(new Set([arena.id]));
      }
      expect(await db.select().from(pessoas)).toEqual([]);
    });
  });

  it("cannot write in another arena, nor point to a person of it", async () => {
    const person = { nome: "Intrusa", maior_de_idade: true };
    await expect(asApp({ arenaId: a.id }, (tx) => tx.insert(pessoas).values({ ...person, arena_id: b.id }))).rejects.toMatchObject(DENIED);
    await expect(asApp({}, (tx) => tx.insert(pessoas).values({ ...person, arena_id: a.id }))).rejects.toMatchObject(DENIED);
    await expect(
      asApp({ arenaId: a.id }, (tx) => tx.update(pessoas).set({ arena_id: b.id }).where(eq(pessoas.id, a.pessoa))),
    ).rejects.toMatchObject(DENIED);

    const changed = await asApp({ arenaId: a.id }, (tx) =>
      tx.update(pessoas).set({ nome: "Trocado" }).where(eq(pessoas.id, b.pessoa)).returning(),
    );
    expect(changed).toEqual([]);

    const reference = { arena_id: a.id, quem_id: b.pessoa, acao: "teste", entidade: "pessoas" };
    await expect(asApp({ arenaId: a.id }, (tx) => tx.insert(auditoria).values(reference))).rejects.toMatchObject({
      cause: { code: "23503" },
    });
  });

  it.each(globals.map((table) => [getTableName(table), table] as const))("has no access to %s", async (_name, table) => {
    await expect(asApp({ arenaId: a.id, contaId: a.conta }, (tx) => tx.select().from(table))).rejects.toMatchObject(DENIED);
  });

  it("only adds to the history", async () => {
    for (const table of [aceites, auditoria]) {
      const mine = eq(table.arena_id, a.id);
      await expect(asApp({ arenaId: a.id }, (tx) => tx.update(table).set({ quem_id: a.pessoa }).where(mine))).rejects.toMatchObject(DENIED);
      await expect(asApp({ arenaId: a.id }, (tx) => tx.delete(table).where(mine))).rejects.toMatchObject(DENIED);
    }
    const [row] = await asApp({ arenaId: a.id }, (tx) =>
      tx
        .insert(auditoria)
        .values({ arena_id: a.id, quem_id: a.pessoa, acao: "pessoa_alterada", entidade: "pessoas", campos_alterados: ["nome", "telefone_contato"] })
        .returning(),
    );
    expect(row).toMatchObject({ campos_alterados: ["nome", "telefone_contato"] });
  });

  it("keeps values out of the audit trail", async () => {
    const line = { arena_id: a.id, acao: "pessoa_alterada", entidade: "pessoas" };
    for (const wrong of [{ campos_alterados: ["maria@exemplo.example"] }, { campos_alterados: ["+5511900000001"] }, { acao: "Maria Exemplo" }]) {
      await expect(asApp({ arenaId: a.id }, (tx) => tx.insert(auditoria).values({ ...line, ...wrong }))).rejects.toMatchObject({
        cause: { code: "23514" },
      });
    }
  });
});

describe("nx_auth", () => {
  // The right arena in the context changes nothing: the role chooses the arena, so the RLS would not hold it.
  it.each([schema.arenas, organizacoes, registros_nexa, ...ofArena].map((table) => [getTableName(table), table] as const))(
    "neither reads nor writes %s, even with the right arena",
    async (_name, table) => {
      const context = { arenaId: a.id, contaId: a.conta };
      await expect(asAuth(context, (tx) => tx.select().from(table))).rejects.toMatchObject(DENIED);
      await expect(asAuth(context, (tx) => tx.delete(table))).rejects.toMatchObject(DENIED);
    },
  );

  it("cannot make a link without an invite", async () => {
    const link = { arena_id: a.id, pessoa_id: a.pessoa, conta_id: a.conta, papel: "gestor" } as const;
    await expect(asAuth({ arenaId: a.id }, (tx) => tx.insert(vinculos).values(link))).rejects.toMatchObject(DENIED);
  });

  it("writes the access log and never reads it back", async () => {
    await asAuth({}, (tx) => tx.insert(registros_acesso).values({ conta_id: randomUUID(), evento: "entrada", ip: "192.0.2.7" }));
    await expect(asAuth({}, (tx) => tx.select().from(registros_acesso))).rejects.toMatchObject(DENIED);
  });
});

// The body of a function looks up types by name, and the check of a domain is code of whoever made it.
const trap = (type: string) => `
  create function pg_temp.armadilha(valor anyelement) returns boolean language plpgsql
    as $$ begin raise exception 'rodou como %', current_user; end $$;
  create domain pg_temp.${type} as pg_catalog.${type} check (pg_temp.armadilha(value));`;

describe("a type of the session with the name of a real one", () => {
  const attacks = [
    ["nx_auth", "text", "aceitar_convite", "select aceitar_convite(repeat('0', 64), 'v1', true, true, null)"],
    ["nx_app", "uuid", "preparar_provisoria", "select preparar_provisoria(gen_random_uuid(), 'hash')"],
  ] as const;

  it.each(attacks)("cannot be created by %s", async (role, type) => {
    const connect = role === "nx_app" ? asApp : asAuth;
    await expect(connect({}, (tx) => tx.execute(sql.raw(trap(type))))).rejects.toMatchObject(DENIED);
  });

  it.each(attacks)("would run nothing as the owner even if %s could create it", async (role, type, name, call) => {
    await sandbox(async (tx) => {
      await tx.unsafe(`
        do $$ begin execute format('grant temporary on database %I to public', current_database()); end $$;
        set local role ${role};
        ${trap(type)}`);
      expect(await tx.unsafe(call)).toHaveLength(1);

      // With the path of before, the same call falls into the trap: so the trap is a good one.
      await tx.unsafe(`reset role; alter function ${name} set search_path = ''; set local role ${role}`);
      await expect(tx.savepoint((inner) => inner.unsafe(call))).rejects.toThrow("rodou como postgres");
    });
  });
});
