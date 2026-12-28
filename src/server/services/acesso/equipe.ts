import { randomBytes, randomInt } from "node:crypto";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type * as z from "zod/mini";
import { type AccessAnswer, type ArenaRole, type newManager, type personInvite, PROVISIONAL_HOURS, PROVISIONAL_LENGTH, refusals } from "@/contracts/acesso";
import { tokenHash } from "../../auth/hash";
import { hashPassword } from "../../auth/password";
import type { Tx } from "../../db";
import { arenas, auditoria, convites, pessoas, vinculos } from "../../db/schema";
import { Refusal } from "../../refusal";
import { refusing } from "./regras";

/*
 * What a manager does with the access of others. Everything runs as nx_app, in a transaction of the arena in the path, so
 * the RLS hides the people of any other arena: an id from there is like one that does not exist.
 */

export type Manager = { pessoa_id: string; nome: string; email: string };

const NO_PERSON = { codigo: "nao_encontrado", mensagem: "Não achamos esta pessoa." } as const;
const NOT_MANAGER = { codigo: "sem_permissao", mensagem: "Você não tem acesso a esta página." } as const;

export const managersOf = async (tx: Tx): Promise<Manager[]> => [...(await tx.execute<Manager>(sql`select pessoa_id, nome, email from gestores_da_arena()`))];

const isManager = and(eq(vinculos.papel, "gestor"), eq(vinculos.situacao, "ativo"));
const isOpen = and(isNull(convites.aceito_em), isNull(convites.anulado_em));

async function record(tx: Tx, arena_id: string, quem_id: string, acao: string, entidade: string, ...ids: string[]): Promise<void> {
  if (ids.length > 0) await tx.insert(auditoria).values(ids.map((entidade_id) => ({ arena_id, quem_id, acao, entidade, entidade_id })));
}

/**
 * Whoever changes a manager holds every manager of the arena, and what the person has there, until the end. It has to be a
 * command of its own (A-51): an `update` that waits for a promotion does not see the role that it made. What comes after
 * this one does. Returns the managers, once the one who asks is still among them.
 *
 * Only active links: `aceitar_convite` holds the invite and then brings back an inactive one, while whoever comes here
 * goes on to void invites. Holding that link too, each would wait for the other.
 */
async function holdManagers(tx: Tx, contaId: string, pessoaId?: string): Promise<{ eu: string; gestores: string[] }> {
  await tx
    .select({ id: vinculos.id })
    .from(vinculos)
    .where(and(eq(vinculos.situacao, "ativo"), or(eq(vinculos.papel, "gestor"), pessoaId ? eq(vinculos.pessoa_id, pessoaId) : undefined)))
    .orderBy(vinculos.id)
    .for("update");
  const links = await tx.select({ pessoa: vinculos.pessoa_id, conta: vinculos.conta_id }).from(vinculos).where(isManager);
  const eu = links.find(({ conta }) => conta === contaId)?.pessoa;
  if (!eu) throw new Refusal(NOT_MANAGER);
  return { eu, gestores: links.map(({ pessoa }) => pessoa) };
}

/** Says which ones it voided: someone may accept, or void, at this same moment. */
const voidInvites = (tx: Tx, papel: ArenaRole, pessoaId: string) =>
  tx
    .update(convites)
    .set({ anulado_em: sql`now()` })
    .where(and(eq(convites.papel, papel), isOpen, eq(convites.pessoa_id, pessoaId)))
    .returning({ id: convites.id });

/**
 * Every open link that whoever stops being a manager may have kept, and come back with (A-69): to be a manager, for
 * themselves in any role, or made by them for anyone, whenever that was. Only the trail knows who made an invite.
 */
const voidWaysBack = (tx: Tx, pessoaIds: string[]) => {
  const madeByThem = tx
    .select({ id: auditoria.entidade_id })
    .from(auditoria)
    .where(and(eq(auditoria.acao, "convite_gerado"), eq(auditoria.entidade, "convites"), inArray(auditoria.quem_id, pessoaIds)));
  return tx
    .update(convites)
    .set({ anulado_em: sql`now()` })
    .where(and(isOpen, or(eq(convites.papel, "gestor"), inArray(convites.pessoa_id, pessoaIds), inArray(convites.id, madeByThem))))
    .returning({ id: convites.id });
};

async function findPerson(tx: Tx, id: string) {
  const [pessoa] = await tx
    .select({ id: pessoas.id, adulto: pessoas.maior_de_idade })
    .from(pessoas)
    .where(and(eq(pessoas.id, id), eq(pessoas.situacao, "ativa")));
  if (!pessoa) throw new Refusal(NO_PERSON);
  return pessoa;
}

const activeRoles = async (tx: Tx, pessoaId: string) =>
  tx.select({ papel: vinculos.papel, conta_id: vinculos.conta_id }).from(vinculos).where(and(eq(vinculos.pessoa_id, pessoaId), eq(vinculos.situacao, "ativo")));

/**
 * Voids the open one first: there is one for each person and role. Call it after `holdManagers`, which puts whoever invites
 * in the same arena in line. The token only exists in the link, and when it expires is for the database to say.
 */
async function makeInvite(tx: Tx, arenaId: string, invite: Pick<typeof convites.$inferInsert, "pessoa_id" | "papel" | "canal">): Promise<{ id: string; token: string; expira_em: Date }> {
  const token = randomBytes(32).toString("base64url");
  await voidInvites(tx, invite.papel, invite.pessoa_id);
  const [made] = await tx
    .insert(convites)
    .values({ arena_id: arenaId, ...invite, token_hash: tokenHash(token) })
    .returning({ id: convites.id, expira_em: convites.expira_em });
  if (!made) throw new Error("no invite");
  return { ...made, token };
}

type Asking = { arenaId: string; contaId: string };

/** The manager gets the link and sends it however they like. It never says whether the person has an account. */
export async function invitePerson(tx: Tx, { arenaId, contaId }: Asking, pessoaId: string, { papel }: z.output<typeof personInvite>) {
  const { eu } = await holdManagers(tx, contaId);
  await findPerson(tx, pessoaId);
  if ((await activeRoles(tx, pessoaId)).some((link) => link.papel === papel)) throw new Refusal(refusals.ja_tem_acesso);
  const invite = await makeInvite(tx, arenaId, { pessoa_id: pessoaId, papel, canal: "entregue_pelo_gestor" });
  await record(tx, arenaId, eu, "convite_gerado", "convites", invite.id);
  return invite;
}

/** No letter or number that is taken for another one when somebody reads it out. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";

/** One refusal for every reason, and the same work before it. */
export async function makeProvisional(tx: Tx, pessoaId: string): Promise<AccessAnswer<"POST /:arena/gestor/pessoas/:id/senha-provisoria">> {
  const senha = Array.from({ length: PROVISIONAL_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  const hash = await hashPassword(senha);
  // The same clock and the same moment the function uses.
  const [made] = await tx.execute<{ feita: boolean; expira_em: string }>(sql`
    select preparar_provisoria(${pessoaId}, ${hash}) as feita, now() + make_interval(hours => ${PROVISIONAL_HOURS}) as expira_em`);
  if (!made?.feita) throw new Refusal(refusals.provisoria);
  return { senha, expira_em: new Date(made.expira_em).toISOString() };
}

export async function listTeam(tx: Tx, contaId: string): Promise<AccessAnswer<"GET /:arena/gestor/equipe">> {
  const [mine] = await tx.select({ pessoa: vinculos.pessoa_id }).from(vinculos).where(and(isManager, eq(vinculos.conta_id, contaId)));
  const invited = await tx
    .select({ pessoa_id: pessoas.id, nome: pessoas.nome, email: sql<string>`coalesce(${pessoas.email_contato}, '')`, expira_em: convites.expira_em })
    .from(convites)
    .innerJoin(pessoas, and(eq(pessoas.arena_id, convites.arena_id), eq(pessoas.id, convites.pessoa_id)))
    .where(and(eq(convites.papel, "gestor"), isOpen, sql`${convites.expira_em} > now()`))
    .orderBy(pessoas.nome, pessoas.id);
  return {
    gestores: (await managersOf(tx)).map(({ pessoa_id, nome, email }) => ({ pessoa_id, nome, email, voce: pessoa_id === mine?.pessoa })),
    convites: invited.map((invite) => ({ ...invite, expira_em: invite.expira_em.toISOString() })),
  };
}

type NewManager = z.output<typeof newManager>;

/** For someone who already comes in. Whoever is a minor, or has no confirmed e-mail, cannot be a manager. */
export async function promote(tx: Tx, { arenaId, contaId }: Asking, pessoaId: string): Promise<{ eu: string }> {
  const { eu, gestores } = await holdManagers(tx, contaId, pessoaId);
  const { adulto } = await findPerson(tx, pessoaId);
  if (gestores.includes(pessoaId)) throw new Refusal(refusals.ja_tem_acesso);
  if (!adulto) throw new Refusal(refusals.gestor_menor);
  const [link] = await activeRoles(tx, pessoaId);
  if (!link) throw new Refusal(refusals.gestor_sem_email);
  // They no longer need one, and a manager never has an invite to be a manager still open.
  await voidInvites(tx, "gestor", pessoaId);
  await refusing({ vinculos_gestor_confirmado: refusals.gestor_sem_email, vinculos_sem_convite: refusals.gestor_sem_email }, () =>
    tx
      .insert(vinculos)
      .values({ arena_id: arenaId, pessoa_id: pessoaId, conta_id: link.conta_id, papel: "gestor" })
      // They were a manager before.
      .onConflictDoUpdate({ target: [vinculos.arena_id, vinculos.pessoa_id, vinculos.papel], set: { situacao: "ativo" } }),
  );
  await record(tx, arenaId, eu, "gestor_promovido", "pessoas", pessoaId);
  return { eu };
}

/** Nothing opens until the person accepts. It never says whether the e-mail has an account. */
export async function inviteManager(
  tx: Tx,
  { arenaId, contaId }: Asking,
  { nome, email }: Extract<NewManager, { acao: "convidar" }>,
): Promise<{ arena: string; token: string }> {
  const { eu } = await holdManagers(tx, contaId);
  // The open invite before the person, the order of `aceitar_convite` (A-74): the other way round, each would wait for the
  // other. A command of its own, so that what comes after sees who came in meanwhile.
  await tx
    .select({ id: convites.id })
    .from(convites)
    .where(and(eq(convites.papel, "gestor"), isOpen, inArray(convites.pessoa_id, tx.select({ id: pessoas.id }).from(pessoas).where(eq(pessoas.email_contato, email)))))
    .orderBy(convites.id)
    .for("update");
  if ((await managersOf(tx)).some((manager) => manager.email === email)) throw new Refusal(refusals.ja_tem_acesso);
  // Invited before and never came in: the same record goes on, with the name as it was typed now.
  const [again] = await tx
    .select({ id: pessoas.id })
    .from(pessoas)
    .where(
      and(
        eq(pessoas.email_contato, email),
        eq(pessoas.situacao, "ativa"),
        pessoas.maior_de_idade,
        sql`exists (select from ${convites} where ${convites.pessoa_id} = ${pessoas.id} and ${convites.papel} = 'gestor')`,
        sql`not exists (select from ${vinculos} where ${vinculos.pessoa_id} = ${pessoas.id})`,
      ),
    )
    .limit(1);
  if (again) await tx.update(pessoas).set({ nome }).where(eq(pessoas.id, again.id));
  const [pessoa] = again ? [again] : await tx.insert(pessoas).values({ arena_id: arenaId, nome, email_contato: email, maior_de_idade: true }).returning({ id: pessoas.id });
  if (!pessoa) throw new Error("no person");
  const { token } = await makeInvite(tx, arenaId, { pessoa_id: pessoa.id, papel: "gestor", canal: "enviado_pelo_sistema" });
  await record(tx, arenaId, eu, "gestor_convidado", "pessoas", pessoa.id);
  const [arena] = await tx.select({ nome: arenas.nome }).from(arenas);
  return { arena: arena?.nome ?? "", token };
}

type WithoutAccess = AccessAnswer<"DELETE /:arena/gestor/equipe/:pessoa_id">["sem_acesso"];

/**
 * Ends the access of whoever last got a temporary password from the one who leaves (A-73). A manager who loses access by it
 * is like the one who leaves, because the same hands may have made passwords and invites in that name: so it goes on to
 * what that manager made. `saindo` has all of them, once each.
 */
async function voidProvisionals(tx: Tx, pessoaId: string, gestores: string[]): Promise<{ saindo: string[]; semAcesso: WithoutAccess }> {
  const saindo = [pessoaId];
  const semAcesso = new Map<string, WithoutAccess[number]>();
  // It grows while it runs.
  for (const id of saindo) {
    for (const person of await tx.execute<WithoutAccess[number]>(sql`select pessoa_id, nome, precisa from anular_provisorias_de(${id})`)) {
      const { pessoa_id, precisa } = person;
      // An invite gives back everything that another temporary password would.
      if (semAcesso.get(pessoa_id)?.precisa !== "convite") semAcesso.set(pessoa_id, person);
      if (precisa === "convite" && gestores.includes(pessoa_id) && !saindo.includes(pessoa_id)) saindo.push(pessoa_id);
    }
  }
  return { saindo, semAcesso: [...semAcesso.values()] };
}

/**
 * Takes a manager away, never oneself, so one is always left. The links they could come back with go too, and so does the
 * access of who could be in their hands, which is who it returns. For who was only invited, it voids that invite.
 */
export async function removeManager(tx: Tx, { arenaId, contaId }: Asking, pessoaId: string): Promise<WithoutAccess> {
  const { eu, gestores } = await holdManagers(tx, contaId, pessoaId);
  if (!gestores.includes(pessoaId)) {
    const [voided] = await voidInvites(tx, "gestor", pessoaId);
    if (!voided) throw new Refusal(NO_PERSON);
    await record(tx, arenaId, eu, "convite_gestor_cancelado", "convites", voided.id);
    return [];
  }
  if (pessoaId === eu) throw new Refusal(refusals.ultimo_gestor);
  // Before the invites: whoever accepts one with their own account holds the account, and then waits for the invite.
  const { saindo, semAcesso } = await voidProvisionals(tx, pessoaId, gestores);
  // Before the link changes: `aceitar_convite` holds an invite and then may wait for a link of this account that is changing.
  const voided = await voidWaysBack(tx, saindo);
  await tx.update(vinculos).set({ situacao: "inativo" }).where(and(eq(vinculos.pessoa_id, pessoaId), isManager));
  await record(tx, arenaId, eu, "gestor_removido", "pessoas", pessoaId);
  await record(tx, arenaId, eu, "convite_anulado", "convites", ...voided.map(({ id }) => id));
  return semAcesso;
}

/** Who made that person a manager, for the notice about it. Null when it was Nexa. */
export async function whoMadeManager(tx: Tx, pessoaId: string): Promise<string | null> {
  const [line] = await tx.execute<{ nome: string }>(sql`
    select p.nome from auditoria a join pessoas p on p.arena_id = a.arena_id and p.id = a.quem_id
    where a.entidade_id = ${pessoaId} and a.acao in ('gestor_promovido', 'gestor_convidado') order by a.quando desc limit 1`);
  return line?.nome ?? null;
}

export async function personOfInvite(tx: Tx, hash: string): Promise<string | null> {
  const [found] = await tx.select({ pessoa: convites.pessoa_id }).from(convites).where(eq(convites.token_hash, hash));
  return found?.pessoa ?? null;
}
