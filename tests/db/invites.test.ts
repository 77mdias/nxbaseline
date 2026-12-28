import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Tx, withContext, withDb } from "@/server/db";
import { convites, vinculos } from "@/server/db/schema";
import { asApp, asAuth, asNexa, ownerUrl } from "./connection";
import { hashOf, makeAccount, makeArena, makeInvite, makeLink, makeMember, makeNexaAccount, makePerson, only, overlap, owner, somePhone } from "./fixtures";

type Arena = Awaited<ReturnType<typeof makeArena>>;
type Declared = { termos?: boolean; maior?: boolean | null };

const accept = async (tx: Tx, token: string, { termos = true, maior = null }: Declared = {}) =>
  only(await tx.execute<{ papel: string | null }>(sql`select aceitar_convite(${token}, 'v1', ${termos}, ${maior}, '192.0.2.7') as papel`)).papel;

const acceptAs = (arena: Arena, contaId: string | undefined, token: string, declared?: Declared) =>
  asAuth({ arenaId: arena.id, contaId }, (tx) => accept(tx, token, declared));

const view = (arena: Arena | undefined, token: string) =>
  asAuth({ arenaId: arena?.id }, async (tx) => [...(await tx.execute(sql`select * from ver_convite(${token})`))]);

/** Everything accepting may save about a person. */
async function saved(arena: Arena, pessoa: string) {
  const [links, phones, terms, trail, invites] = await Promise.all([
    owner`select conta_id, papel, situacao from vinculos where arena_id = ${arena.id} and pessoa_id = ${pessoa}`,
    owner`select conta_id, telefone from logins_telefone where arena_id = ${arena.id} and pessoa_id = ${pessoa}`,
    owner`select documento, versao, canal, host(ip) as ip from aceites where arena_id = ${arena.id} and quem_id = ${pessoa} order by documento`,
    owner`select acao, entidade from auditoria where arena_id = ${arena.id} and quem_id = ${pessoa}`,
    owner`select aceito_em is not null as aceito from convites where arena_id = ${arena.id} and pessoa_id = ${pessoa}`,
  ]);
  return { links: [...links], phones: [...phones], terms: [...terms], trail: [...trail], invites: [...invites] };
}
const NOTHING = { links: [], phones: [], terms: [], trail: [], invites: [{ aceito: false }] };

let arena: Arena;
let telefone: string;
let pessoa: string;
beforeEach(async () => {
  arena = await makeArena();
  telefone = somePhone();
  pessoa = await makePerson(arena, telefone);
});

describe("seeing an invite", () => {
  it("shows the arena, the role and the masked phone, and nothing else", async () => {
    const token = await makeInvite(arena, pessoa);
    expect(await view(arena, token)).toEqual([{ arena: "Arena de Teste", papel: "aluno", telefone: `(••) •••••-${telefone.slice(-4)}` }]);
  });

  it("does not offer the phone to a manager, nor to who has none", async () => {
    expect(await view(arena, await makeInvite(arena, pessoa, "gestor"))).toMatchObject([{ papel: "gestor", telefone: null }]);
    expect(await view(arena, await makeInvite(arena, await makePerson(arena)))).toMatchObject([{ telefone: null }]);
  });
});

describe("an invite that is not good", () => {
  const past = new Date(Date.now() - 1000);
  it.each([
    ["expired", async () => makeInvite(arena, pessoa, "aluno", { criado_em: new Date(Date.now() - 60_000), expira_em: past })],
    ["voided", async () => makeInvite(arena, pessoa, "aluno", { anulado_em: past })],
    ["used", async () => makeInvite(arena, pessoa, "aluno", { aceito_em: past })],
    ["made up", async () => hashOf(randomUUID())],
    ["of another arena", async () => {
      const other = await makeArena();
      return makeInvite(other, await makePerson(other));
    }],
  ])("%s: shows nothing, links nothing, and looks like the others", async (_case, make) => {
    const token = await make();
    const conta = await makeAccount("com e-mail");
    expect(await view(arena, token)).toEqual([]);
    expect(await acceptAs(arena, conta, token)).toBeNull();
    expect(await owner`select from vinculos where conta_id = ${conta}`).toHaveLength(0);
  });

  it("does not work without arena or account in the context", async () => {
    const token = await makeInvite(arena, pessoa);
    expect(await view(undefined, token)).toEqual([]);
    expect(await asAuth({ contaId: await makeAccount("com e-mail") }, (tx) => accept(tx, token))).toBeNull();
    expect(await acceptAs(arena, undefined, token)).toBeNull();
    expect(await acceptAs(arena, randomUUID(), token)).toBeNull();
    expect(await saved(arena, pessoa)).toEqual(NOTHING);
  });
});

describe("accepting", () => {
  it("saves link, phone, terms, trail and mark, for an account with e-mail", async () => {
    const conta = await makeAccount("com e-mail");
    expect(await acceptAs(arena, conta, await makeInvite(arena, pessoa))).toBe("aluno");
    expect(await saved(arena, pessoa)).toEqual({
      links: [{ conta_id: conta, papel: "aluno", situacao: "ativo" }],
      phones: [{ conta_id: conta, telefone }],
      terms: [{ documento: "termos_de_uso", versao: "v1", canal: "enviado_pelo_sistema", ip: "192.0.2.7" }],
      trail: [{ acao: "convite_aceito", entidade: "convites" }],
      invites: [{ aceito: true }],
    });
  });

  it("records that the manager delivered it when the account has no e-mail, whatever the invite says", async () => {
    expect(await acceptAs(arena, await makeAccount("sem e-mail"), await makeInvite(arena, pessoa))).toBe("aluno");
    expect((await saved(arena, pessoa)).terms).toMatchObject([{ canal: "entregue_pelo_gestor" }]);
  });

  it("asks a manager to declare being an adult, and keeps the declaration", async () => {
    const conta = await makeAccount("com e-mail");
    const token = await makeInvite(arena, pessoa, "gestor");
    for (const maior of [null, false]) expect(await acceptAs(arena, conta, token, { maior })).toBeNull();
    expect(await saved(arena, pessoa)).toEqual(NOTHING);

    expect(await acceptAs(arena, conta, token, { termos: false, maior: true })).toBe("gestor");
    expect((await saved(arena, pessoa)).terms).toMatchObject([{ documento: "maior_de_18" }]);
  });

  it("refuses a manager without e-mail, with nothing saved", async () => {
    const token = await makeInvite(arena, pessoa, "gestor");
    expect(await acceptAs(arena, await makeAccount("sem e-mail"), token, { maior: true })).toBeNull();
    expect(await saved(arena, pessoa)).toEqual(NOTHING);
  });

  it.each([
    ["with a real e-mail nobody confirmed", (id: string) => owner`update "user" set email = ${`${id}@exemplo.example`} where id = ${id}`, "sem e-mail"],
    ["of Nexa", (id: string) => owner`update "user" set admin_nexa = true where id = ${id}`, "com e-mail"],
  ] as const)("refuses an account %s, with nothing saved", async (_case, change, kind) => {
    const conta = await makeAccount(kind);
    await change(conta);
    expect(await acceptAs(arena, conta, await makeInvite(arena, pessoa))).toBeNull();
    expect(await saved(arena, pessoa)).toEqual(NOTHING);
  });

  it("refuses an account without e-mail from another arena, even when the link there has ended", async () => {
    const conta = await makeAccount("sem e-mail");
    const other = await makeArena();
    await makeLink(other, await makePerson(other), conta, "aluno", "inativo");
    expect(await acceptAs(arena, conta, await makeInvite(arena, pessoa))).toBeNull();
    expect(await saved(arena, pessoa)).toEqual(NOTHING);
  });

  it("without e-mail, needs a phone nobody else uses in the arena; with e-mail, goes on without it", async () => {
    const holder = await makeMember(arena, "aluno", undefined, telefone);
    const token = await makeInvite(arena, pessoa);
    expect(await acceptAs(arena, await makeAccount("sem e-mail"), token)).toBeNull();
    expect(await saved(arena, pessoa)).toEqual(NOTHING);

    expect(await acceptAs(arena, await makeAccount("com e-mail"), token)).toBe("aluno");
    expect((await saved(arena, pessoa)).phones).toEqual([]);
    expect((await saved(arena, holder.pessoa)).phones).toEqual([{ conta_id: holder.conta, telefone }]);

    const noPhone = await makePerson(arena);
    expect(await acceptAs(arena, await makeAccount("sem e-mail"), await makeInvite(arena, noPhone))).toBeNull();
  });

  it("keeps one account for each person: another one only after the first has no access", async () => {
    const first = await makeAccount("com e-mail");
    await makeLink(arena, pessoa, first, "aluno");
    await owner`insert into logins_telefone ${owner({ arena_id: arena.id, pessoa_id: pessoa, conta_id: first, telefone })}`;
    const second = await makeAccount("com e-mail");
    const token = await makeInvite(arena, pessoa, "aluno");
    expect(await acceptAs(arena, second, token)).toBeNull();

    await owner`update vinculos set situacao = 'inativo' where arena_id = ${arena.id} and pessoa_id = ${pessoa}`;
    expect(await acceptAs(arena, second, token)).toBe("aluno");
    expect(await saved(arena, pessoa)).toMatchObject({
      links: [{ conta_id: second, situacao: "ativo" }],
      phones: [{ conta_id: second, telefone }],
    });
  });
});

describe("at the same time", () => {
  it("lets only one of two accounts use the same invite", async () => {
    const token = await makeInvite(arena, pessoa);
    const accounts = [await makeAccount("com e-mail"), await makeAccount("com e-mail")];
    const run = (tx: Tx) => accept(tx, token);
    expect(await overlap(run, run, [{ arenaId: arena.id, contaId: accounts[0] }, { arenaId: arena.id, contaId: accounts[1] }])).toEqual([
      { status: "fulfilled", value: "aluno" },
      { status: "fulfilled", value: null },
    ]);
    expect((await saved(arena, pessoa)).links).toMatchObject([{ conta_id: accounts[0] }]);
  });

  it("lets an account without e-mail into only one of two arenas", async () => {
    const conta = await makeAccount("sem e-mail");
    const other = await makeArena();
    const there = await makePerson(other, somePhone());
    const [here, elsewhere] = [await makeInvite(arena, pessoa), await makeInvite(other, there)];
    expect(
      await overlap((tx) => accept(tx, here), (tx) => accept(tx, elsewhere), [
        { arenaId: arena.id, contaId: conta },
        { arenaId: other.id, contaId: conta },
      ]),
    ).toEqual([
      { status: "fulfilled", value: "aluno" },
      { status: "fulfilled", value: null },
    ]);
    expect(await saved(other, there)).toEqual(NOTHING);
  });

  it("holds without the function too: the trigger alone queues two links", async () => {
    const conta = await makeAccount("sem e-mail");
    const other = await makeArena();
    const link = (at: Arena, pessoa_id: string) => (tx: Tx) =>
      tx.insert(vinculos).values({ arena_id: at.id, pessoa_id, conta_id: conta, papel: "aluno" });
    const [one, two] = await overlap(
      link(arena, pessoa),
      link(other, await makePerson(other)),
      [{ arenaId: arena.id }, { arenaId: other.id }],
      // The app cannot link an account from outside, so this is the owner.
      (context, run) => withDb({ connectionString: ownerUrl }, (db) => withContext(db, context, run)),
    );
    expect(one.status).toBe("fulfilled");
    expect(two).toMatchObject({ status: "rejected", reason: { cause: { code: "23514", constraint_name: "vinculos_sem_email_uma_arena" } } });
  });

  it("does not turn into a deadlock when both already hold the lock of a foreign key on the account", async () => {
    const conta = await makeAccount("sem e-mail");
    const other = await makeArena();
    const there = await makePerson(other);
    const [one, two] = await Promise.all([owner.reserve(), owner.reserve()]);
    try {
      for (const connection of [one, two]) {
        await connection`begin`;
        await connection`select from "user" where id = ${conta} for key share`;
      }
      const link = async (connection: typeof one, at: Arena, pessoa_id: string) => {
        await connection`insert into vinculos ${connection({ arena_id: at.id, pessoa_id, conta_id: conta, papel: "aluno" })}`;
        await connection`commit`;
      };
      // Either one may get there first.
      const results = await Promise.allSettled([link(one, arena, pessoa), link(two, other, there)]);
      expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
      expect(results).toContainEqual(
        expect.objectContaining({ reason: expect.objectContaining({ constraint_name: "vinculos_sem_email_uma_arena" }) }),
      );
    } finally {
      await Promise.all([one`rollback`, two`rollback`]);
      one.release();
      two.release();
    }
  });
});

/** Runs `act` in a transaction whose `now()` is before what `make` saves, as when it waited in line. */
const later = <T>(connect: typeof asAuth, context: object, make: () => Promise<string>, act: (tx: Tx, token: string) => Promise<T>) =>
  connect(context, async (tx) => {
    await tx.execute(sql`select 1`);
    return act(tx, await make());
  });

describe("in a transaction that began before the invite was made", () => {
  it("accepts it", async () => {
    const conta = await makeAccount("com e-mail");
    expect(await later(asAuth, { arenaId: arena.id, contaId: conta }, () => makeInvite(arena, pessoa), accept)).toBe("aluno");
  });

  it("voids it", async () => {
    await later(asApp, { arenaId: arena.id }, () => makeInvite(arena, pessoa), (tx, token) =>
      tx.update(convites).set({ anulado_em: new Date() }).where(eq(convites.token_hash, token)));
    expect(await owner`select from convites where pessoa_id = ${pessoa} and anulado_em is not null`).toHaveLength(1);
  });

  it("lets Nexa invite the first manager twice at once, and only the second invite is good", async () => {
    const empty = await makeArena();
    const [first, second] = [hashOf(randomUUID()), hashOf(randomUUID())];
    const invite = async (tx: Tx, token: string) =>
      only(await tx.execute<{ ok: boolean }>(sql`select convidar_primeiro_gestor(${empty.id}, 'Gestora', 'gestora@exemplo.example', ${token}) as ok`)).ok;
    const nexa = await makeNexaAccount();
    const waiting = asNexa(nexa, async (tx) => {
      const { pid } = only(await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`));
      // The other one starts later, gets there first, and holds the arena until this one waits for it.
      let mine: Promise<boolean> | undefined;
      await asNexa(nexa, async (other) => {
        expect(await invite(other, first)).toBe(true);
        mine = invite(tx, second);
        mine.catch(() => {});
        await expect.poll(async () => (await owner`select from pg_stat_activity where pid = ${pid} and wait_event_type = 'Lock'`).length).toBe(1);
      });
      return mine;
    });
    expect(await waiting).toBe(true);
    const open = await owner`select token_hash from convites where arena_id = ${empty.id} and anulado_em is null`;
    expect([...open]).toEqual([{ token_hash: second }]);
  });
});

describe("the person of an invite", () => {
  it("is still active: whoever was removed gets no access back", async () => {
    const token = await makeInvite(arena, pessoa);
    await owner`update pessoas set nome = 'Pessoa removida', telefone_contato = null, situacao = 'excluida' where id = ${pessoa}`;
    expect(await view(arena, token)).toEqual([]);
    expect(await acceptAs(arena, await makeAccount("com e-mail"), token)).toBeNull();
    expect(await saved(arena, pessoa)).toEqual(NOTHING);
  });

  it("does not end up with two accounts when invites for two roles are accepted at once", async () => {
    const [asStudent, asTeacher] = [await makeInvite(arena, pessoa, "aluno"), await makeInvite(arena, pessoa, "professor")];
    const contexts: [object, object] = [
      { arenaId: arena.id, contaId: await makeAccount("com e-mail") },
      { arenaId: arena.id, contaId: await makeAccount("com e-mail") },
    ];
    expect(await overlap((tx) => accept(tx, asStudent), (tx) => accept(tx, asTeacher), contexts)).toEqual([
      { status: "fulfilled", value: "aluno" },
      { status: "fulfilled", value: null },
    ]);
    expect((await saved(arena, pessoa)).links).toHaveLength(1);
  });
});

const dated = (criado_em: Date | undefined, expira_em: Date) =>
  asApp({ arenaId: arena.id }, (tx) =>
    tx.insert(convites).values({ arena_id: arena.id, pessoa_id: pessoa, papel: "aluno", token_hash: hashOf(randomUUID()), canal: "entregue_pelo_gestor", criado_em, expira_em }),
  );

describe("the marks of an invite", () => {
  const LOCKED = { code: "23514", constraint_name: "convites_marca_unica" };

  it("go from empty to filled once, even for the owner", async () => {
    const used = await makeInvite(arena, pessoa);
    expect(await acceptAs(arena, await makeAccount("com e-mail"), used)).toBe("aluno");
    await expect(owner`update convites set aceito_em = null where token_hash = ${used}`).rejects.toMatchObject(LOCKED);
    await expect(owner`update convites set aceito_em = now() + interval '1 day' where token_hash = ${used}`).rejects.toMatchObject(LOCKED);
  });

  it("let nx_app void an invite, but not bring it back, nor say it was accepted", async () => {
    const token = await makeInvite(arena, pessoa);
    const change = (values: { anulado_em?: Date | null; aceito_em?: Date }) =>
      asApp({ arenaId: arena.id }, (tx) => tx.update(convites).set(values).where(eq(convites.token_hash, token)));
    await expect(change({ aceito_em: new Date() })).rejects.toMatchObject({ cause: { code: "42501" } });
    await change({ anulado_em: new Date() });
    await expect(change({ anulado_em: null })).rejects.toMatchObject({ cause: LOCKED });
    expect(await acceptAs(arena, await makeAccount("com e-mail"), token)).toBeNull();
  });

  it("keep an invite good for 7 days at most, however it is dated", async () => {
    const day = 24 * 60 * 60 * 1000;
    const from = (days: number) => new Date(Date.now() + days * day);
    for (const [criado_em, expira_em] of [
      [undefined, from(36_500)],
      [undefined, from(7.01)],
      [undefined, from(-1)],
      [from(-1), from(6.01)],
    ] as const) {
      await expect(dated(criado_em, expira_em)).rejects.toMatchObject({ cause: { constraint_name: "convites_ate_7_dias" } });
    }
    // Dated in the future, it would be good for years.
    await expect(dated(from(3650), from(3655))).rejects.toMatchObject({ cause: { constraint_name: "convites_criado_no_futuro" } });
    await dated(undefined, from(6.99));
  });

  it("and never give it another term, not even the owner, inside a function or out", async () => {
    const token = await makeInvite(arena, pessoa);
    const nextDay = "criado_em + interval '1 day'";
    for (const change of ["expira_em = expira_em + interval '1 hour'", `criado_em = ${nextDay}`, `criado_em = ${nextDay}, expira_em = ${nextDay} + interval '7 days'`]) {
      await expect(owner.unsafe(`update convites set ${change} where token_hash = '${token}'`)).rejects.toMatchObject({
        code: "23514",
        constraint_name: "convites_prazo_fixo",
      });
      await expect(
        asApp({ arenaId: arena.id }, (tx) => tx.execute(sql.raw(`update convites set ${change} where token_hash = '${token}'`))),
      ).rejects.toMatchObject({ cause: { code: "42501" } });
    }
  });

  it("leave one open invite for each person and role", async () => {
    await makeInvite(arena, pessoa);
    await expect(makeInvite(arena, pessoa)).rejects.toMatchObject({ constraint_name: "convites_aberto" });
  });
});
