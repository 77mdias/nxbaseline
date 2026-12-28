import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { ArenaRole } from "@/contracts/acesso";
import { user, vinculos } from "@/server/db/schema";
import { asApp, asAuth, asNexa } from "./connection";
import { hashOf, makeAccount, makeArena, makeInvite, makeLink, makeMember, makePerson, only, owner, somePhone } from "./fixtures";

type Arena = Awaited<ReturnType<typeof makeArena>>;

const violation = (constraint_name: string) => ({ cause: { code: "23514", constraint_name } });

let arena: Arena;
beforeEach(async () => {
  arena = await makeArena();
});

const link = (pessoa_id: string, conta_id: string, papel: ArenaRole) =>
  asApp({ arenaId: arena.id }, (tx) => tx.insert(vinculos).values({ arena_id: arena.id, pessoa_id, conta_id, papel }));

const rolesOf = async (pessoa: string) =>
  (await owner<{ papel: string }[]>`select papel from vinculos where pessoa_id = ${pessoa} and situacao = 'ativo' order by papel`).map(({ papel }) => papel);

const setStatus = (pessoa_id: string, situacao: "ativo" | "inativo") =>
  asApp({ arenaId: arena.id }, (tx) => tx.update(vinculos).set({ situacao }).where(eq(vinculos.pessoa_id, pessoa_id)));

const change = (id: string, values: Partial<typeof user.$inferInsert>) => asAuth({}, (tx) => tx.update(user).set(values).where(eq(user.id, id)));

const accountOf = (at: Arena | undefined, telefone: string) =>
  asAuth({ arenaId: at?.id }, async (tx) => only(await tx.execute<{ id: string | null }>(sql`select conta_por_telefone(${telefone}) as id`)).id);

const prepare = (contaId: string, pessoa: string, hash = "hash novo") =>
  asApp({ arenaId: arena.id, contaId }, async (tx) => only(await tx.execute<{ ok: boolean }>(sql`select preparar_provisoria(${pessoa}, ${hash}) as ok`)).ok);

const passwordOf = async (conta: string) => only(await owner<{ password: string }[]>`select password from account where "userId" = ${conta}`).password;

type NewArena = { organizacao?: string; plano?: string };

const register = ({ organizacao, plano = "pro" }: NewArena = {}) =>
  asNexa(async (tx) => {
    const slug = `arena-${randomUUID().slice(0, 8)}`;
    const rows = await tx.execute<{ id: string }>(
      sql`select cadastrar_arena(${organizacao ?? null}::uuid, 'Organização', ${plano}, 'Arena Nova', ${slug}, null, null, null) as id`,
    );
    return { id: only(rows).id, slug };
  });

const listed = async (id: string) =>
  (await asNexa(async (tx) => [...(await tx.execute<Record<string, unknown>>(sql`select * from listar_arenas()`))])).find((row) => row.id === id);

const invite = (id: string, token: string, email = "gestora@exemplo.example") =>
  asNexa(async (tx) =>
    only(await tx.execute<{ ok: boolean }>(sql`
      select convidar_primeiro_gestor(${id}, 'Gestora', ${email}, ${token}, now() + interval '7 days') as ok
    `)).ok);

const linksOf = (contaId?: string) => asAuth({ contaId }, async (tx) => [...(await tx.execute(sql`select * from meus_vinculos()`))]);

const managersOf = (arenaId?: string) => asApp({ arenaId }, async (tx) => [...(await tx.execute(sql`select * from gestores_da_arena()`))]);

const correct = (id: string, cnpj: string | null, endereco: string | null) =>
  asNexa(async (tx) => only(await tx.execute<{ ok: boolean }>(sql`select corrigir_arena(${id}, ${cnpj}, ${endereco}, null) as ok`)).ok);

describe("an account without a confirmed e-mail", () => {
  it("never manages, neither with a new role nor with a promotion", async () => {
    const { pessoa, conta } = await makeMember(arena, "aluno", await makeAccount("sem e-mail"));
    await expect(link(pessoa, conta, "gestor")).rejects.toMatchObject(violation("vinculos_gestor_confirmado"));
    // nx_app cannot even change a role; the owner is refused by the trigger.
    await expect(
      asApp({ arenaId: arena.id }, (tx) => tx.update(vinculos).set({ papel: "gestor" }).where(eq(vinculos.pessoa_id, pessoa))),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(owner`update vinculos set papel = 'gestor' where pessoa_id = ${pessoa}`).rejects.toMatchObject({
      constraint_name: "vinculos_gestor_confirmado",
    });
    await link(pessoa, conta, "socio");
  });

  it("stays in one arena, even when the first link has ended", async () => {
    const { conta } = await makeMember(arena, "aluno", await makeAccount("sem e-mail"));
    await owner`update vinculos set situacao = 'inativo' where conta_id = ${conta}`;
    const other = await makeArena();
    const there = await makePerson(other);
    await expect(makeLink(other, there, conta, "aluno")).rejects.toMatchObject({ constraint_name: "vinculos_sem_email_uma_arena" });

    await owner`update "user" set email = ${`${conta}@exemplo.example`}, "emailVerified" = true where id = ${conta}`;
    await makeLink(other, there, conta, "gestor");
  });
});

describe("a link the app makes by itself, without an invite", () => {
  const REFUSED = violation("vinculos_sem_convite");

  it("gives another role to whoever is already there, takes it away and gives it back", async () => {
    const { pessoa, conta } = await makeMember(arena, "aluno");
    await link(pessoa, conta, "gestor");
    const manager = and(eq(vinculos.pessoa_id, pessoa), eq(vinculos.papel, "gestor"));
    await asApp({ arenaId: arena.id }, (tx) => tx.update(vinculos).set({ situacao: "inativo" }).where(manager));
    expect(await rolesOf(pessoa)).toEqual(["aluno"]);
    await asApp({ arenaId: arena.id }, (tx) =>
      tx
        .insert(vinculos)
        .values({ arena_id: arena.id, pessoa_id: pessoa, conta_id: conta, papel: "gestor" })
        .onConflictDoUpdate({ target: [vinculos.arena_id, vinculos.pessoa_id, vinculos.papel], set: { situacao: "ativo" } }),
    );
    await link(pessoa, conta, "professor");
    expect(await rolesOf(pessoa)).toEqual(["aluno", "gestor", "professor"]);
    await setStatus(pessoa, "inativo");
    expect(await rolesOf(pessoa)).toEqual([]);
  });

  it("refuses an account that is not of that person there", async () => {
    const { pessoa } = await makeMember(arena, "aluno");
    const colleague = await makeMember(arena, "professor");
    const outsider = await makeMember(await makeArena(), "aluno");
    const nobody = await makePerson(arena);
    for (const conta of [colleague.conta, outsider.conta, await makeAccount("com e-mail")]) {
      await expect(link(pessoa, conta, "gestor")).rejects.toMatchObject(REFUSED);
      await expect(link(nobody, conta, "aluno")).rejects.toMatchObject(REFUSED);
    }
    expect(await rolesOf(pessoa)).toEqual(["aluno"]);
    expect(await rolesOf(nobody)).toEqual([]);
  });

  it("refuses whoever has left, who cannot be brought back first either", async () => {
    const { pessoa, conta } = await makeMember(arena, "aluno");
    await setStatus(pessoa, "inativo");
    await expect(link(pessoa, conta, "gestor")).rejects.toMatchObject(REFUSED);
    await expect(setStatus(pessoa, "ativo")).rejects.toMatchObject(REFUSED);
    expect(await rolesOf(pessoa)).toEqual([]);
  });
});

describe("the e-mail of an account", () => {
  it("can change after confirmed, but not go back or be removed", async () => {
    const id = await makeAccount("com e-mail");
    await change(id, { email: `novo-${id}@exemplo.example` });
    await expect(change(id, { emailVerified: false })).rejects.toMatchObject(violation("user_email_confirmado"));
    await expect(change(id, { email: `${id}@sem-email.invalid` })).rejects.toMatchObject(violation("user_sem_email_nunca_confirmado"));
  });

  it("is asked of a Nexa account, and ends a temporary password", async () => {
    const id = await makeAccount("sem e-mail");
    await expect(change(id, { emailVerified: true })).rejects.toMatchObject(violation("user_sem_email_nunca_confirmado"));
    await expect(owner`update "user" set admin_nexa = true where id = ${id}`).rejects.toMatchObject({
      constraint_name: "user_admin_nexa_confirmado",
    });
    await change(id, { trocar_senha: true });
    const confirmed = { email: `${id}@exemplo.example`, emailVerified: true };
    await expect(change(id, confirmed)).rejects.toMatchObject(violation("user_provisoria_so_sem_email"));
    await change(id, { ...confirmed, trocar_senha: false });
  });
});

describe("a Nexa account", () => {
  it("is marked only by the owner of the database, neither when created nor later by the sign-in", async () => {
    const values = { email: `${randomUUID()}@exemplo.example`, emailVerified: true, admin_nexa: true };
    await expect(asAuth({}, (tx) => tx.insert(user).values(values))).rejects.toMatchObject(violation("user_admin_nexa_ao_criar"));

    const id = await makeAccount("com e-mail");
    await expect(change(id, { admin_nexa: true })).rejects.toMatchObject(violation("user_admin_nexa_ao_alterar"));
    await owner`update "user" set admin_nexa = true where id = ${id}`;
    await expect(change(id, { admin_nexa: false })).rejects.toMatchObject(violation("user_admin_nexa_ao_alterar"));
  });
});

describe("signing in by phone", () => {
  it("finds the account only in the arena of the phone, and only with an active link", async () => {
    const telefone = somePhone();
    const other = await makeArena();
    const here = await makeMember(arena, "aluno", undefined, telefone);
    expect(await accountOf(arena, telefone)).toBe(here.conta);
    expect(await accountOf(other, telefone)).toBeNull();
    expect(await accountOf(undefined, telefone)).toBeNull();

    const there = await makeMember(other, "aluno", undefined, telefone);
    expect(await accountOf(other, telefone)).toBe(there.conta);
    expect(await accountOf(arena, telefone)).toBe(here.conta);

    await owner`update vinculos set situacao = 'inativo' where conta_id = ${here.conta}`;
    expect(await accountOf(arena, telefone)).toBeNull();
  });

  it("does not follow the phone to another account of the same arena", async () => {
    const telefone = somePhone();
    const { pessoa } = await makeMember(arena, "aluno", undefined, telefone);
    await owner`update vinculos set conta_id = ${await makeAccount("com e-mail")} where pessoa_id = ${pessoa}`;
    expect(await accountOf(arena, telefone)).toBeNull();
  });
});

describe("what a sign-in reads", () => {
  it("finds an arena by its slug, for both roles", async () => {
    for (const connect of [asApp, asAuth]) {
      const find = (slug: string) => connect({}, async (tx) => [...(await tx.execute(sql`select * from arena_por_slug(${slug})`))]);
      expect(await find(arena.slug)).toEqual([{ id: arena.id, nome: "Arena de Teste", situacao: "ativa" }]);
      expect(await find("nao-existe")).toEqual([]);
    }
  });

  it("lists the active links of the account in the context, with its masked phone", async () => {
    const conta = await makeAccount("com e-mail");
    const telefone = somePhone();
    const { pessoa } = await makeMember(arena, "aluno", conta, telefone);
    await makeLink(arena, pessoa, conta, "professor");
    const other = await makeArena();
    await makeLink(other, await makePerson(other), conta, "aluno", "inativo");
    await makeMember(arena, "aluno");

    const row = { arena_id: arena.id, slug: arena.slug, arena: "Arena de Teste", telefone: `(••) •••••-${telefone.slice(-4)}` };
    expect(await linksOf(conta)).toEqual([{ ...row, papel: "aluno" }, { ...row, papel: "professor" }]);
    expect(await linksOf()).toEqual([]);
  });

  it("gives an account each role once in an arena", async () => {
    const { conta } = await makeMember(arena, "aluno");
    await expect(makeMember(arena, "aluno", conta)).rejects.toMatchObject({ constraint_name: "vinculos_conta_ativa" });
  });
});

describe("a temporary password", () => {
  let gestor: Awaited<ReturnType<typeof makeMember>>;
  beforeEach(async () => {
    gestor = await makeMember(arena, "gestor");
  });

  it("replaces the password, ends sessions and codes, and is on record", async () => {
    const { pessoa, conta } = await makeMember(arena, "aluno", await makeAccount("sem e-mail"));
    await owner`insert into session ${owner({ userId: conta, token: randomUUID(), expiresAt: new Date(Date.now() + 60_000) })}`;
    await owner`insert into verification ${owner({ identifier: "codigo", value: "x", conta_id: conta, expiresAt: new Date(Date.now() + 60_000) })}`;
    expect(await prepare(gestor.conta, pessoa)).toBe(true);

    expect(await passwordOf(conta)).toBe("hash novo");
    const [state] = await owner`
      select trocar_senha, provisoria_usada_em, provisoria_expira_em - now() between interval '23 hours' and interval '24 hours' as um_dia,
        (select count(*)::int from session where "userId" = u.id) as sessoes,
        (select count(*)::int from verification where conta_id = u.id) as codigos
      from "user" u where id = ${conta}`;
    expect(state).toEqual({ trocar_senha: true, provisoria_usada_em: null, um_dia: true, sessoes: 0, codigos: 0 });
    expect([...(await owner`select quem_id, entidade_id from auditoria where arena_id = ${arena.id} and acao = 'senha_provisoria_gerada'`)]).toEqual([
      { quem_id: gestor.pessoa, entidade_id: pessoa },
    ]);
  });

  it("has one refusal for every reason, and changes nothing", async () => {
    const other = await makeArena();
    const withEmail = await makeMember(arena, "aluno");
    const manager = await makeMember(arena, "gestor");
    const elsewhere = await makeMember(other, "aluno", await makeAccount("sem e-mail"));
    const left = await makeMember(arena, "aluno", await makeAccount("sem e-mail"));
    await owner`update vinculos set situacao = 'inativo' where conta_id = ${left.conta}`;
    for (const { pessoa, conta } of [withEmail, manager, elsewhere, left]) {
      expect(await prepare(gestor.conta, pessoa)).toBe(false);
      expect(await passwordOf(conta)).toBe("hash antigo");
    }
    expect(await prepare(gestor.conta, randomUUID())).toBe(false);
  });

  it("is made only by an active manager of the arena", async () => {
    const { pessoa, conta } = await makeMember(arena, "aluno", await makeAccount("sem e-mail"));
    const teacher = await makeMember(arena, "professor");
    const outsider = await makeMember(await makeArena(), "gestor");
    for (const caller of [teacher.conta, outsider.conta, conta]) expect(await prepare(caller, pessoa)).toBe(false);
    await owner`update vinculos set situacao = 'inativo' where conta_id = ${gestor.conta}`;
    expect(await prepare(gestor.conta, pessoa)).toBe(false);
  });
});

describe("the managers of an arena", () => {
  it("are the active ones, without the id of the account", async () => {
    const { pessoa, conta } = await makeMember(arena, "gestor");
    const former = await makeMember(arena, "gestor");
    await owner`update vinculos set situacao = 'inativo' where conta_id = ${former.conta}`;
    await makeMember(arena, "professor");
    await makeMember(await makeArena(), "gestor");
    expect(await managersOf(arena.id)).toEqual([{ pessoa_id: pessoa, nome: "Pessoa de Teste", email: `${conta}@exemplo.example` }]);
    expect(await managersOf()).toEqual([]);
  });
});

describe("the Nexa panel", () => {
  it("leaves a line in each arena where the person is active, without address or other arena", async () => {
    const other = await makeArena();
    const left = await makeArena();
    const { pessoa, conta } = await makeMember(arena, "aluno");
    await makeLink(arena, pessoa, conta, "socio");
    const there = await makeMember(other, "aluno", conta);
    await makeLink(left, await makePerson(left), conta, "aluno", "inativo");
    const record = (motivo: string | null) => asNexa(async (tx) => [...(await tx.execute(sql`select registrar_troca_email(${conta}, ${motivo})`))]);

    for (const motivo of ["texto livre", "", null]) {
      await expect(record(motivo)).rejects.toMatchObject({ cause: { constraint_name: "auditoria_motivo_check" } });
    }
    expect(await record("perdeu_acesso")).toEqual([{ registrar_troca_email: null }]);

    const lines = await owner`select * from auditoria where arena_id in (${arena.id}, ${other.id}, ${left.id}) order by arena_id = ${other.id}`;
    const line = { quem_id: null, acao: "email_trocado_pela_nexa", entidade: "pessoas", campos_alterados: ["email"], motivo: "perdeu_acesso" };
    expect([...lines]).toEqual([
      { ...line, arena_id: arena.id, entidade_id: pessoa, id: expect.any(String), quando: expect.any(Date) },
      { ...line, arena_id: other.id, entidade_id: there.pessoa, id: expect.any(String), quando: expect.any(Date) },
    ]);
  });

  it("takes the other role on purpose: nx_auth alone executes none of its functions", async () => {
    await expect(asAuth({}, (tx) => tx.execute(sql`select * from listar_arenas()`))).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(asNexa((tx) => tx.execute(sql`select * from pessoas`))).rejects.toMatchObject({ cause: { code: "42501" } });
  });

  it("registers arenas up to the limit of the plan, and corrects what the privacy terms need", async () => {
    const one = await register();
    const row = await listed(one.id);
    expect(row).toMatchObject({ slug: one.slug, plano: "pro", cnpj: null, tem_gestor: false, situacao: "ativa" });
    await expect(register({ organizacao: String(row?.organizacao_id) })).rejects.toMatchObject(violation("organizacoes_limite_unidades"));

    const premium = String((await listed((await register({ plano: "premium" })).id))?.organizacao_id);
    await register({ organizacao: premium });
    await register({ organizacao: premium });
    await expect(register({ organizacao: premium })).rejects.toMatchObject(violation("organizacoes_limite_unidades"));

    expect(await correct(one.id, "12ABC34501DE35", null)).toBe(true);
    expect(await correct(one.id, null, "Rua Exemplo, 1")).toBe(true);
    expect(await listed(one.id)).toMatchObject({ cnpj: "12ABC34501DE35", endereco: "Rua Exemplo, 1", contato_privacidade: null });
    expect(await correct(randomUUID(), null, null)).toBe(false);
  });

  it("invites the first manager again while there is none, and never after", async () => {
    const { id } = await register();
    const [wrong, right] = [hashOf(randomUUID()), hashOf(randomUUID())];
    expect(await invite(id, wrong, "errado@exemplo.example")).toBe(true);
    expect(await invite(id, right)).toBe(true);
    expect([...(await owner`select nome, email_contato from pessoas where arena_id = ${id}`)]).toEqual([
      { nome: "Gestora", email_contato: "gestora@exemplo.example" },
    ]);

    const contaId = await makeAccount("com e-mail");
    const accept = (token: string) =>
      asAuth({ arenaId: id, contaId }, async (tx) =>
        only(await tx.execute<{ papel: string | null }>(sql`select aceitar_convite(${token}, 'v1', true, true, null) as papel`)).papel);
    expect(await accept(wrong)).toBeNull();
    expect(await accept(right)).toBe("gestor");
    expect(await listed(id)).toMatchObject({ tem_gestor: true });

    // An invite of the manager stays as it is.
    const colleague = await makeInvite({ id }, await makePerson({ id }), "gestor");
    expect(await invite(id, hashOf(randomUUID()))).toBe(false);
    expect([...(await owner`select anulado_em from convites where token_hash = ${colleague}`)]).toEqual([{ anulado_em: null }]);
    expect(await invite(randomUUID(), hashOf(randomUUID()))).toBe(false);
  });
});
