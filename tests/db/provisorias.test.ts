import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { asApp } from "./connection";
import { makeAccount, makeArena, makeLink, makeMember, makePerson, only, overlap, owner } from "./fixtures";

/* Taking a manager away ends what they could still open with a temporary password they made (A-73). Everything as nx_app. */

type Arena = Awaited<ReturnType<typeof makeArena>>;
type Member = Awaited<ReturnType<typeof makeMember>>;

let arena: Arena;
let leaving: Member;
let staying: Member;
beforeEach(async () => {
  arena = await makeArena();
  [leaving, staying] = [await makeMember(arena, "gestor"), await makeMember(arena, "gestor")];
});

const prepareIn = (by: Member, pessoa: string) => sql`select preparar_provisoria(${pessoa}, ${`hash de ${by.conta}`}) as ok`;
const prepare = (by: Member, { pessoa }: Member, at = arena) =>
  asApp({ arenaId: at.id, contaId: by.conta }, async (tx) => only(await tx.execute<{ ok: boolean }>(prepareIn(by, pessoa))).ok);
const end = (by = staying.conta, who = leaving.pessoa) =>
  asApp({ arenaId: arena.id, contaId: by }, async (tx) => [...(await tx.execute(sql`select * from anular_provisorias_de(${who})`))]);

const phoneOnly = async (at = arena) => makeMember(at, "aluno", await makeAccount("sem e-mail"));
const open = (conta: string) =>
  Promise.all([
    owner`insert into session ${owner({ userId: conta, token: randomUUID(), expiresAt: new Date(Date.now() + 60_000) })}`,
    owner`insert into verification ${owner({ identifier: "codigo", value: "x", conta_id: conta, expiresAt: new Date(Date.now() + 60_000) })}`,
  ]);
/** What the person does with it: signs in, chooses a password, confirms an e-mail. */
const use = ({ conta }: Member) => owner`update "user" set provisoria_usada_em = now() where id = ${conta}`;
const replace = async ({ conta }: Member) => {
  await owner`update account set password = 'escolhida' where "userId" = ${conta}`;
  await owner`update "user" set trocar_senha = false, provisoria_expira_em = null, provisoria_usada_em = null where id = ${conta}`;
};
const confirm = async (member: Member) => {
  await replace(member);
  await owner`update "user" set email = ${`${member.conta}@exemplo.example`}, "emailVerified" = true where id = ${member.conta}`;
};
const madeDaysAgo = ({ pessoa }: Member, days: number) =>
  owner`update auditoria set quando = now() - make_interval(days => ${days}) where entidade_id = ${pessoa} and acao = 'senha_provisoria_gerada'`;

const stateOf = async ({ conta }: Member) =>
  only(await owner`
    select a.password as senha, u.trocar_senha, u.provisoria_expira_em is not null as provisoria,
      (select count(*)::int from session where "userId" = u.id) as sessoes,
      (select count(*)::int from verification where conta_id = u.id) as codigos,
      (select array_agg(v.arena_id || ' ' || v.papel || ' ' || v.situacao order by v.papel) from vinculos v where v.conta_id = u.id) as vinculos
    from "user" u join account a on a."userId" = u.id where u.id = ${conta}`);
const trail = async (acao: string, at = arena) =>
  (await owner`select quem_id, entidade, entidade_id from auditoria where arena_id = ${at.id} and acao = ${acao} order by quando`).map((line) => ({ ...line }));

const nome = "Pessoa de Teste";
const ENDED = { senha: "", trocar_senha: false, provisoria: false, sessoes: 0, codigos: 0 };

describe("an account without a confirmed e-mail", () => {
  it.each([
    ["not used yet", async () => {}],
    ["used", use],
    ["already replaced by a password of their own", replace],
  ])("loses the password, the sessions and the codes, and is on record: %s", async (_when, then) => {
    const student = await phoneOnly();
    expect(await prepare(leaving, student)).toBe(true);
    await then(student);
    await open(student.conta);

    expect(await end()).toEqual([{ pessoa_id: student.pessoa, nome, precisa: "provisoria" }]);
    // The link stays: another temporary password is enough.
    expect(await stateOf(student)).toEqual({ ...ENDED, vinculos: [`${arena.id} aluno ativo`] });
    expect(await trail("senha_provisoria_anulada")).toEqual([{ quem_id: staying.pessoa, entidade: "pessoas", entidade_id: student.pessoa }]);
    expect(await trail("acesso_encerrado")).toEqual([]);
    expect(await prepare(staying, student)).toBe(true);
  });

  it("counts for 7 days", async () => {
    const [recent, old] = [await phoneOnly(), await phoneOnly()];
    for (const student of [recent, old]) await prepare(leaving, student);
    await madeDaysAgo(recent, 6);
    await madeDaysAgo(old, 8);
    const before = await stateOf(old);
    expect(await end()).toEqual([{ pessoa_id: recent.pessoa, nome, precisa: "provisoria" }]);
    expect(await stateOf(old)).toEqual(before);
  });

  it("is left alone when another manager made the last one, or when it was theirs from the beginning", async () => {
    const [again, other, never] = [await phoneOnly(), await phoneOnly(), await phoneOnly()];
    await prepare(leaving, again);
    await prepare(staying, again);
    await prepare(staying, other);
    const before = await Promise.all([again, other, never].map(stateOf));
    expect(await end()).toEqual([]);
    expect(await Promise.all([again, other, never].map(stateOf))).toEqual(before);
    // The other way round, the last one is of who leaves.
    await prepare(leaving, again);
    expect(await end()).toHaveLength(1);
  });

  it("goes by the password that stayed when two are made at once, whichever request began first", async () => {
    const student = await phoneOnly();
    await asApp({ arenaId: arena.id, contaId: leaving.conta }, async (tx) => {
      // `now()` of this transaction is from before the one of the other manager.
      await tx.execute(sql`select now()`);
      expect(await prepare(staying, student)).toBe(true);
      await tx.execute(prepareIn(leaving, student.pessoa));
    });
    expect(await stateOf(student)).toMatchObject({ senha: `hash de ${leaving.conta}` });
    expect(await end()).toHaveLength(1);
  });

  it("is done once: not again to someone who has come back since then", async () => {
    const student = await phoneOnly();
    await prepare(leaving, student);
    expect(await end()).toHaveLength(1);
    await replace(student);
    expect(await end()).toEqual([]);
    expect(await stateOf(student)).toMatchObject({ senha: "escolhida" });
  });
});

describe("an account that confirmed an e-mail after it", () => {
  it("loses every link in this arena, and nothing else anywhere", async () => {
    const student = await phoneOnly();
    await makeLink(arena, student.pessoa, student.conta, "socio");
    await prepare(leaving, student);
    await confirm(student);
    const other = await makeArena();
    await makeLink(other, await makePerson(other), student.conta, "professor");
    await open(student.conta);

    expect(await end()).toEqual([{ pessoa_id: student.pessoa, nome, precisa: "convite" }]);
    expect(await stateOf(student)).toEqual({
      senha: "escolhida",
      trocar_senha: false,
      provisoria: false,
      sessoes: 1,
      codigos: 1,
      vinculos: [`${arena.id} aluno inativo`, `${other.id} professor ativo`, `${arena.id} socio inativo`],
    });
    expect(await trail("acesso_encerrado")).toEqual([{ quem_id: staying.pessoa, entidade: "pessoas", entidade_id: student.pessoa }]);
    expect(await trail("senha_provisoria_anulada")).toEqual([]);
    expect(await owner`select from auditoria where arena_id = ${other.id}`).toHaveLength(0);
  });

  it("goes the same way when it is of another manager, but never when it is of who asks", async () => {
    const [asking, third] = [await phoneOnly(), await phoneOnly()];
    for (const person of [asking, third]) {
      await prepare(leaving, person);
      await confirm(person);
      await makeLink(arena, person.pessoa, person.conta, "gestor");
    }
    const before = await stateOf(asking);
    expect(await end(asking.conta)).toEqual([{ pessoa_id: third.pessoa, nome, precisa: "convite" }]);
    expect(await stateOf(asking)).toEqual(before);
    expect(await stateOf(third)).toMatchObject({ vinculos: [`${arena.id} aluno inativo`, `${arena.id} gestor inativo`] });
  });
});

describe("who may ask", () => {
  it("is only an active manager of the arena in the context, and a refusal changes nothing", async () => {
    const student = await phoneOnly();
    await prepare(leaving, student);
    const elsewhere = await makeArena();
    const [teacher, outsider, former] = [await makeMember(arena, "professor"), await makeMember(elsewhere, "gestor"), await makeMember(arena, "gestor")];
    await owner`update vinculos set situacao = 'inativo' where conta_id = ${former.conta}`;
    const before = await stateOf(student);
    for (const conta of [teacher.conta, outsider.conta, former.conta, student.conta, ""]) {
      await expect(end(conta)).rejects.toMatchObject({ cause: { code: "42501" } });
    }
    const nowhere = asApp({ contaId: staying.conta }, (tx) => tx.execute(sql`select * from anular_provisorias_de(${leaving.pessoa})`));
    await expect(nowhere).rejects.toMatchObject({ cause: { code: "42501" } });
    expect(await stateOf(student)).toEqual(before);
    expect(await end()).toHaveLength(1);
  });

  it("does not reach another arena, not even what the same manager did there", async () => {
    const other = await makeArena();
    await makeLink(other, await makePerson(other), leaving.conta, "gestor");
    const theirs = await phoneOnly(other);
    expect(await prepare(leaving, theirs, other)).toBe(true);
    const [there] = await owner<{ pessoa_id: string }[]>`select pessoa_id from vinculos where arena_id = ${other.id} and conta_id = ${leaving.conta}`;
    const before = await stateOf(theirs);
    for (const who of [leaving.pessoa, there?.pessoa_id ?? ""]) expect(await end(staying.conta, who)).toEqual([]);
    expect(await stateOf(theirs)).toEqual(before);
    expect(await trail("senha_provisoria_anulada", other)).toEqual([]);
  });
});

const context = (by: Member) => ({ arenaId: arena.id, contaId: by.conta });
const value = (result: PromiseSettledResult<unknown> | undefined) => (result?.status === "fulfilled" ? result.value : result);

describe("a temporary password made at the same moment", () => {
  it("made first: whoever takes the manager away waits, and finds it", async () => {
    const student = await phoneOnly();
    const [made, ended] = await overlap<unknown[]>(
      async (tx) => [...(await tx.execute(prepareIn(leaving, student.pessoa)))],
      async (tx) => [...(await tx.execute(sql`select precisa from anular_provisorias_de(${leaving.pessoa})`))],
      [context(leaving), context(staying)],
      asApp,
    );
    expect([value(made), value(ended)]).toEqual([[{ ok: true }], [{ precisa: "provisoria" }]]);
    expect(await stateOf(student)).toMatchObject(ENDED);
  });

  it("taken away first: it waits, and is refused", async () => {
    const student = await phoneOnly();
    const before = await stateOf(student);
    const [ended, made] = await overlap<unknown[]>(
      async (tx) => {
        const rows = [...(await tx.execute(sql`select * from anular_provisorias_de(${leaving.pessoa})`))];
        await tx.execute(sql`update vinculos set situacao = 'inativo' where pessoa_id = ${leaving.pessoa}`);
        return rows;
      },
      async (tx) => [...(await tx.execute(prepareIn(leaving, student.pessoa)))],
      [context(staying), context(leaving)],
      asApp,
    );
    expect([value(ended), value(made)]).toEqual([[], [{ ok: false }]]);
    expect(await stateOf(student)).toEqual(before);
  });
});
