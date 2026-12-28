import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ArenaRole } from "@/contracts/acesso";
import type { Tx } from "@/server/db";
import { arenas, registros_nexa, responsaveis, user, vinculos } from "@/server/db/schema";
import { asApp, asAuth, asNexa } from "./connection";
import { hashOf, makeAccount, makeArena, makeLink, makeMember, makeNexaAccount, makePerson, only, overlap, owner, somePhone } from "./fixtures";

type Arena = Awaited<ReturnType<typeof makeArena>>;

const violation = (constraint_name: string) => ({ cause: { code: "23514", constraint_name } });

let nexa: string;
beforeAll(async () => {
  nexa = await makeNexaAccount();
});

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

const register = ({ organizacao, plano = "pro" }: NewArena = {}, by: string | undefined = nexa) =>
  asNexa(by, async (tx) => {
    const slug = `arena-${randomUUID().slice(0, 8)}`;
    const rows = await tx.execute<{ id: string }>(
      sql`select cadastrar_arena(${organizacao ?? null}::uuid, 'Organização', ${plano}, 'Arena Nova', ${slug}, null, null, null) as id`,
    );
    return { id: only(rows).id, slug };
  });

const listed = async (id: string) =>
  (await asNexa(undefined, async (tx) => [...(await tx.execute<Record<string, unknown>>(sql`select * from listar_arenas()`))])).find((row) => row.id === id);

const invite = (id: string, token: string, email = "gestora@exemplo.example", by = nexa) =>
  asNexa(by, async (tx) =>
    only(await tx.execute<{ ok: boolean }>(sql`select convidar_primeiro_gestor(${id}, 'Gestora', ${email}, ${token}) as ok`)).ok);

const linksOf = (contaId?: string) => asAuth({ contaId }, async (tx) => [...(await tx.execute(sql`select * from meus_vinculos()`))]);

const managersOf = (arenaId?: string) => asApp({ arenaId }, async (tx) => [...(await tx.execute(sql`select * from gestores_da_arena()`))]);

const correct = (id: string, cnpj: string | null, endereco: string | null, by = nexa) =>
  asNexa(by, async (tx) => only(await tx.execute<{ ok: boolean }>(sql`select corrigir_arena(${id}, ${cnpj}, ${endereco}, null) as ok`)).ok);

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

const bothHere = () => [{ arenaId: arena.id }, { arenaId: arena.id }] as [object, object];
const promote = (pessoa_id: string, conta_id: string) => (tx: Tx) =>
  tx.insert(vinculos).values({ arena_id: arena.id, pessoa_id, conta_id, papel: "gestor" }).then(() => "done");
// Two commands: the second one sees what was saved while the first one waited.
const removeAll = (pessoa_id: string) => async (tx: Tx) => {
  await tx.select().from(vinculos).where(eq(vinculos.pessoa_id, pessoa_id)).for("update");
  await tx.update(vinculos).set({ situacao: "inativo" }).where(eq(vinculos.pessoa_id, pessoa_id));
  return "done";
};

/** The route of a promotion: a new role, or the one that ended. */
const promoteBack = (pessoa_id: string, conta_id: string) =>
  asApp({ arenaId: arena.id }, (tx) =>
    tx
      .insert(vinculos)
      .values({ arena_id: arena.id, pessoa_id, conta_id, papel: "gestor" })
      .onConflictDoUpdate({ target: [vinculos.arena_id, vinculos.pessoa_id, vinculos.papel], set: { situacao: "ativo" } }),
  );
const managerLink = async (pessoa_id: string) =>
  only(await owner<{ conta_id: string; situacao: string }[]>`select conta_id, situacao from vinculos where pessoa_id = ${pessoa_id} and papel = 'gestor'`);
/** Still a manager with the old account, in a link that ended, and a student with the new one. */
async function backWith(kind: "com e-mail" | "sem e-mail"): Promise<{ pessoa: string; antiga: string; nova: string }> {
  const { pessoa, conta: antiga } = await makeMember(arena, "gestor");
  await setStatus(pessoa, "inativo");
  const nova = await makeAccount(kind);
  await makeLink(arena, pessoa, nova, "aluno");
  return { pessoa, antiga, nova };
}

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

  describe("for whoever managed with one account, left, and came back with another", () => {
    it("gives the role back to the account of today", async () => {
      const { pessoa, nova } = await backWith("com e-mail");
      await promoteBack(pessoa, nova);
      expect(await managerLink(pessoa)).toEqual({ conta_id: nova, situacao: "ativo" });
      expect(await rolesOf(pessoa)).toEqual(["aluno", "gestor"]);
    });

    it("never to the old one, which has no access any more", async () => {
      const { pessoa, antiga } = await backWith("com e-mail");
      await expect(promoteBack(pessoa, antiga)).rejects.toMatchObject(REFUSED);
      expect(await managerLink(pessoa)).toEqual({ conta_id: antiga, situacao: "inativo" });
    });

    it("nor to an account without a confirmed e-mail", async () => {
      const { pessoa, antiga, nova } = await backWith("sem e-mail");
      await expect(promoteBack(pessoa, nova)).rejects.toMatchObject(violation("vinculos_gestor_confirmado"));
      // Not even without naming the account.
      const manager = and(eq(vinculos.pessoa_id, pessoa), eq(vinculos.papel, "gestor"));
      await expect(asApp({ arenaId: arena.id }, (tx) => tx.update(vinculos).set({ situacao: "ativo" }).where(manager))).rejects.toMatchObject(
        violation("vinculos_gestor_confirmado"),
      );
      expect(await managerLink(pessoa)).toEqual({ conta_id: antiga, situacao: "inativo" });
    });

    it("and the app cannot choose the account of a link, whatever it is", async () => {
      const { pessoa, nova } = await backWith("com e-mail");
      const colleague = await makeMember(arena, "professor");
      const outsider = await makeMember(await makeArena(), "aluno");
      for (const conta_id of [nova, colleague.conta, outsider.conta, await makeAccount("com e-mail")]) {
        for (const values of [{ conta_id }, { conta_id, situacao: "ativo" }, { conta_id, situacao: "inativo" }] as const) {
          await expect(
            asApp({ arenaId: arena.id }, (tx) => tx.update(vinculos).set(values).where(eq(vinculos.pessoa_id, pessoa))),
          ).rejects.toMatchObject({ cause: { code: "42501" } });
        }
      }
    });

    it("refuses the promotion while someone takes away the access of today", async () => {
      const { pessoa, antiga, nova } = await backWith("com e-mail");
      const again = (tx: Tx) =>
        tx
          .insert(vinculos)
          .values({ arena_id: arena.id, pessoa_id: pessoa, conta_id: nova, papel: "gestor" })
          .onConflictDoUpdate({ target: [vinculos.arena_id, vinculos.pessoa_id, vinculos.papel], set: { situacao: "ativo" } })
          .then(() => "done");
      const [removal, promotion] = await overlap(removeAll(pessoa), again, bothHere(), asApp);
      expect(removal.status).toBe("fulfilled");
      expect(promotion).toMatchObject({ status: "rejected", reason: REFUSED });
      expect(await managerLink(pessoa)).toEqual({ conta_id: antiga, situacao: "inativo" });
    });
  });

  describe("while another manager takes away the only access of the person", () => {
    it("refuses the promotion that comes second", async () => {
      const { pessoa, conta } = await makeMember(arena, "aluno");
      const [removal, promotion] = await overlap(removeAll(pessoa), promote(pessoa, conta), bothHere(), asApp);
      expect(removal.status).toBe("fulfilled");
      expect(promotion).toMatchObject({ status: "rejected", reason: REFUSED });
      expect(await rolesOf(pessoa)).toEqual([]);
    });

    it("makes the removal that comes second wait, and take the new role too", async () => {
      const { pessoa, conta } = await makeMember(arena, "aluno");
      const results = await overlap(promote(pessoa, conta), removeAll(pessoa), bothHere(), asApp);
      expect(results.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);
      expect(await rolesOf(pessoa)).toEqual([]);
    });
  });

  it("lets one role be taken away while someone else takes away them all", async () => {
    const { pessoa, conta } = await makeMember(arena, "aluno");
    await makeLink(arena, pessoa, conta, "professor");
    const remove = (tx: Tx, papel: ArenaRole) =>
      tx.update(vinculos).set({ situacao: "inativo" }).where(and(eq(vinculos.pessoa_id, pessoa), eq(vinculos.papel, papel)));
    await asApp({ arenaId: arena.id }, async (all) => {
      await remove(all, "aluno");
      // If this one waited for the lock above, neither could go on.
      await asApp({ arenaId: arena.id }, async (tx) => {
        await tx.execute(sql`set local lock_timeout = '1s'`);
        await remove(tx, "professor");
      });
      await remove(all, "professor");
    });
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

const recordChange = (conta: string, motivo: string | null, by = nexa) =>
  asNexa(by, async (tx) => [...(await tx.execute(sql`select registrar_troca_email(${conta}, ${motivo})`))]);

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

describe("the authorization of a guardian", () => {
  it("ends once: the app cannot open it again, nor change when it ended", async () => {
    const menor_id = await makePerson(arena);
    const responsavel_id = await makePerson(arena);
    const alter = (values: { fim?: Date | null; login_do_menor?: boolean }) =>
      asApp({ arenaId: arena.id }, (tx) => tx.update(responsaveis).set(values).where(eq(responsaveis.menor_id, menor_id)));
    await asApp({ arenaId: arena.id }, (tx) => tx.insert(responsaveis).values({ arena_id: arena.id, menor_id, responsavel_id, parentesco: "mae" }));
    await alter({ login_do_menor: true });
    await alter({ fim: new Date(Date.now() + 1000) });
    for (const fim of [null, new Date(Date.now() + 5000)]) {
      await expect(alter({ fim })).rejects.toMatchObject(violation("responsaveis_fim_unico"));
    }
    await alter({ login_do_menor: false });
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

    for (const motivo of ["texto livre", "", null]) {
      await expect(recordChange(conta, motivo)).rejects.toMatchObject({ cause: { constraint_name: "auditoria_motivo_check" } });
    }
    expect(await recordChange(conta, "perdeu_acesso")).toEqual([{ registrar_troca_email: null }]);

    const lines = await owner`select * from auditoria where arena_id in (${arena.id}, ${other.id}, ${left.id}) order by arena_id = ${other.id}`;
    const line = { quem_id: null, acao: "email_trocado_pela_nexa", entidade: "pessoas", campos_alterados: ["email"], motivo: "perdeu_acesso" };
    expect([...lines]).toEqual([
      { ...line, arena_id: arena.id, entidade_id: pessoa, id: expect.any(String), quando: expect.any(Date) },
      { ...line, arena_id: other.id, entidade_id: there.pessoa, id: expect.any(String), quando: expect.any(Date) },
    ]);
  });

  it("takes the other role on purpose: nx_auth alone executes none of its functions", async () => {
    await expect(asAuth({}, (tx) => tx.execute(sql`select * from listar_arenas()`))).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(asNexa(nexa, (tx) => tx.execute(sql`select * from pessoas`))).rejects.toMatchObject({ cause: { code: "42501" } });
  });

  it("registers arenas up to the limit of the plan, and corrects what the privacy terms need", async () => {
    const one = await register();
    const row = await listed(one.id);
    expect(row).toMatchObject({ slug: one.slug, plano: "pro", cnpj: null, teve_gestor: false, situacao: "ativa" });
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

  it("invites the first manager again until one accepts, and never after, not even when none is left", async () => {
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
    expect(await listed(id)).toMatchObject({ teve_gestor: true });

    const refuses = async () => {
      expect(await invite(id, hashOf(randomUUID()))).toBe(false);
      expect(await invite(randomUUID(), hashOf(randomUUID()))).toBe(false);
    };
    await refuses();
    await owner`update vinculos set situacao = 'inativo' where arena_id = ${id}`;
    await refuses();
    expect(await listed(id)).toMatchObject({ teve_gestor: true });

    // One line for each invite that went out, and none for a refusal.
    const lines = await owner`
      select a.quem_id, a.entidade, c.token_hash from auditoria a join convites c on c.arena_id = a.arena_id and c.id = a.entidade_id
      where a.arena_id = ${id} and a.acao = 'gestor_convidado_pela_nexa' order by c.token_hash = ${right}`;
    expect([...lines]).toEqual([wrong, right].map((token_hash) => ({ quem_id: null, entidade: "convites", token_hash })));
  });
});

const recorded = async (...accounts: string[]) =>
  (await owner`select conta_id, acao, alvo_id from registros_nexa where conta_id = any (${accounts}) order by quando`).map((line) => ({ ...line }));

describe("which account of Nexa did what (A-77)", () => {
  it("is on record for each action, and the trail of the arena still says only that it was Nexa", async () => {
    const [one, two] = [await makeNexaAccount(), await makeNexaAccount()];
    const { id } = await register({}, one);
    await correct(id, null, "Rua Exemplo, 1", two);
    await invite(id, hashOf(randomUUID()), "gestora@exemplo.example", one);
    // The person is active in no arena, so no trail has a line about it.
    const nobody = await makeAccount("com e-mail");
    await recordChange(nobody, "perdeu_acesso", two);

    const { convite } = only(await owner<{ convite: string }[]>`select id as convite from convites where arena_id = ${id}`);
    expect(await recorded(one, two)).toEqual([
      { conta_id: one, acao: "arena_cadastrada", alvo_id: id },
      { conta_id: two, acao: "arena_corrigida", alvo_id: id },
      { conta_id: one, acao: "primeiro_gestor_convidado", alvo_id: convite },
      { conta_id: two, acao: "email_trocado", alvo_id: nobody },
    ]);
    const trail = await owner`select to_jsonb(a)::text as linha, quem_id, entidade_id from auditoria a where arena_id = ${id}`;
    expect(trail).toMatchObject([{ quem_id: null, entidade_id: convite }]);
    for (const account of [one, two]) expect(trail[0]?.linha).not.toContain(account);

    // The line stays when the account goes away.
    await owner`delete from "user" where id = ${two}`;
    expect(await recorded(two)).toHaveLength(2);
  });

  it("leaves no line for what did not happen", async () => {
    const by = await makeNexaAccount();
    const { id } = await register();
    await makeMember({ id }, "gestor");
    expect([await correct(randomUUID(), null, "Rua Exemplo, 1", by), await invite(id, hashOf(randomUUID()), "gestora@exemplo.example", by)]).toEqual([false, false]);
    await expect(recordChange(randomUUID(), "texto livre", by)).resolves.toHaveLength(1);
    await expect(recordChange((await makeMember(arena, "aluno")).conta, "texto livre", by)).rejects.toMatchObject(violation("auditoria_motivo_check"));
    expect((await recorded(by)).map(({ acao }) => acao)).toEqual(["email_trocado"]);
  });

  it("has to be known: without one, or with an account that is not of Nexa, nothing happens", async () => {
    const { id } = await register();
    const manager = await makeMember(arena, "gestor");
    const count = async () => only(await owner`select (select count(*)::int from arenas where organizacao_id = a.organizacao_id) as arenas, a.endereco from arenas a where a.id = ${id}`);
    const before = await count();
    for (const by of ["", manager.conta, randomUUID()]) {
      const attempts = [
        () => register({}, by),
        () => correct(id, null, "Rua Exemplo, 1", by),
        () => invite(id, hashOf(randomUUID()), "gestora@exemplo.example", by),
        () => recordChange(manager.conta, "perdeu_acesso", by),
      ];
      for (const attempt of attempts) await expect(attempt()).rejects.toMatchObject({ cause: { code: "42501", message: "só uma conta da Nexa faz isto" } });
    }
    expect(await count()).toEqual(before);
    expect(await owner`select from convites where arena_id = ${id}`).toHaveLength(0);
    expect(await owner`select from auditoria where arena_id = ${arena.id}`).toHaveLength(0);
    expect(await recorded(manager.conta)).toEqual([]);
  });

  it("is out of reach of every role of the app", async () => {
    const row = { conta_id: nexa, acao: "arena_corrigida", alvo_id: arena.id } as const;
    const context = { arenaId: arena.id, contaId: nexa };
    const roles = [(run: (tx: Tx) => Promise<unknown>) => asApp(context, run), (run: (tx: Tx) => Promise<unknown>) => asAuth(context, run), (run: (tx: Tx) => Promise<unknown>) => asNexa(nexa, run)];
    const attempts = [
      (tx: Tx) => tx.select().from(registros_nexa),
      (tx: Tx) => tx.insert(registros_nexa).values(row),
      (tx: Tx) => tx.update(registros_nexa).set(row),
      (tx: Tx) => tx.delete(registros_nexa),
      (tx: Tx) => tx.execute(sql`select conta_da_nexa()`),
    ];
    for (const as of roles) for (const attempt of attempts) await expect(as(attempt)).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});

const dateOf = async (id: string) => only(await owner<{ quando: Date | null }[]>`select primeiro_gestor_em as quando from arenas where id = ${id}`).quando;

describe("the date of the first manager (A-52)", () => {
  it("is saved once, when the first link of a manager is made, and only in that arena", async () => {
    const other = await makeArena();
    await makeMember(arena, "professor");
    expect(await dateOf(arena.id)).toBeNull();
    // By the owner of the database, as in the manual.
    await makeMember(arena, "gestor");
    const first = await dateOf(arena.id);
    expect(first).toEqual(expect.any(Date));
    await makeMember(arena, "gestor");
    expect(await dateOf(arena.id)).toEqual(first);
    expect(await dateOf(other.id)).toBeNull();
  });

  it("neither changes nor goes away, not even by the owner", async () => {
    await makeMember(arena, "gestor");
    for (const quando of [null, new Date(0)]) {
      await expect(owner`update arenas set primeiro_gestor_em = ${quando} where id = ${arena.id}`).rejects.toMatchObject({ code: "23514", constraint_name: "arenas_primeiro_gestor_unico" });
    }
  });

  it("goes on closing the invite of Nexa after the link is gone", async () => {
    const { id } = await register();
    const { conta } = await makeMember({ id }, "gestor");
    await owner`delete from vinculos where conta_id = ${conta}`;
    expect(await invite(id, hashOf(randomUUID()))).toBe(false);
    expect(await listed(id)).toMatchObject({ teve_gestor: true });
  });

  it("is read by the app only in its own arena, and never written", async () => {
    await makeMember(arena, "gestor");
    await makeMember(await makeArena(), "gestor");
    expect(await asApp({ arenaId: arena.id }, (tx) => tx.select({ id: arenas.id, quando: arenas.primeiro_gestor_em }).from(arenas))).toEqual([{ id: arena.id, quando: await dateOf(arena.id) }]);
    await expect(asApp({ arenaId: arena.id }, (tx) => tx.update(arenas).set({ primeiro_gestor_em: null }))).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});
