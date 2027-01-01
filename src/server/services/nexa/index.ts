import { randomBytes } from "node:crypto";
import { and, eq, not, sql } from "drizzle-orm";
import type * as z from "zod/mini";
import { type AccessAnswer, type arenaCorrection, type lostEmailChange, type newArena, refusals } from "@/contracts/acesso";
import { replacePassword } from "../../auth";
import { countMessage } from "../../auth/attempts";
import { tokenHash } from "../../auth/hash";
import { type Db, type Tx, withContext } from "../../db";
import { user } from "../../db/schema";
import type { Env } from "../../env";
import { Refusal } from "../../refusal";
import { record } from "../acesso/conta";
import { refusing } from "../acesso/regras";
import { confirmSecondFactor } from "../acesso/segundo-fator";

/* What the panel of Nexa does. Of the arenas, it reaches only the functions of `nx_nexa`: no table, and nobody's data. */

const NO_ARENA = { codigo: "nao_encontrado", mensagem: "Não achamos esta arena." } as const;
const NO_ORGANIZATION = { codigo: "nao_encontrado", mensagem: "Não achamos esta organização." } as const;
const NO_ACCOUNT = { codigo: "nao_encontrado", mensagem: "Não achamos conta com este e-mail." } as const;

/**
 * Only while `run` calls those functions: the tables of the accounts belong to the role that comes back after it. The ones
 * that write refuse a context without `contaId`: they record which account of Nexa did it.
 */
async function asNexa<T>(tx: Tx, run: () => Promise<T>): Promise<T> {
  await tx.execute(sql`set local role nx_nexa`);
  const result = await run();
  await tx.execute(sql`set local role none`);
  return result;
}

type Arena = AccessAnswer<"GET /nexa/arenas">["arenas"][number];
type ArenaRow = Omit<Arena, "organizacao"> & { organizacao_id: string; organizacao: string } & Pick<Arena["organizacao"], "plano" | "teste_ate">;

async function readArenas(tx: Tx, id?: string): Promise<Arena[]> {
  const rows = await tx.execute<ArenaRow>(sql`
    select id, organizacao_id, organizacao, plano, teste_ate, nome, slug, cnpj, endereco, contato_privacidade, situacao, criado_em, teve_gestor
    from listar_arenas() ${id ? sql`where id = ${id}` : sql``} order by criado_em desc, id`);
  return rows.map(({ organizacao_id, organizacao, plano, teste_ate, criado_em, ...arena }) => ({
    ...arena,
    organizacao: { id: organizacao_id, nome: organizacao, plano, teste_ate: new Date(teste_ate).toISOString() },
    criado_em: new Date(criado_em).toISOString(),
  }));
}

async function readArena(tx: Tx, id: string): Promise<Arena> {
  const [arena] = await readArenas(tx, id);
  if (!arena) throw new Refusal(NO_ARENA);
  return arena;
}

/** The newest first. */
export const listArenas = (db: Db): Promise<Arena[]> => withContext(db, { readOnly: true }, (tx) => asNexa(tx, () => readArenas(tx)));

type Asking = { contaId: string; ip: string };
type FirstManager = z.output<typeof newArena>["gestor"];

/** Voids the invite from before. It works until someone accepts one, and never again after that. The token only exists in the link. */
async function inviteFirstManager(tx: Tx, arenaId: string, { nome, email }: FirstManager): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const [invited] = await tx.execute<{ feito: boolean }>(sql`select convidar_primeiro_gestor(${arenaId}, ${nome}, ${email}, ${tokenHash(token)}) as feito`);
  if (!invited?.feito) throw new Refusal(refusals.ja_teve_gestor);
  return token;
}

/** Last, and in the same transaction: past the limit nothing is saved, and what is refused before it does not count. */
const countInvite = (tx: Tx, env: Env, { email }: FirstManager, { contaId, ip }: Asking) => countMessage(tx, env, [["email", email], ["conta", contaId]], ip);

/** The arena and the invite of its first manager, or neither. `token` goes in the message, after this is saved. */
export function registerArena(db: Db, env: Env, asking: Asking, pedido: z.output<typeof newArena>): Promise<{ arena: Arena; token: string }> {
  const { organizacao, nome, slug, cnpj, endereco, contato_privacidade, gestor } = pedido;
  const [id, name, plan] = organizacao.tipo === "nova" ? [null, organizacao.nome, organizacao.plano] : [organizacao.id, null, null];
  const rules = { arenas_slug_key: refusals.slug_em_uso, organizacoes_limite_unidades: refusals.limite_unidades, arenas_organizacao_id_fkey: NO_ORGANIZATION };
  return withContext(db, { contaId: asking.contaId }, async (tx) => {
    const made = await asNexa(tx, async () => {
      const [arena] = await refusing(rules, () =>
        tx.execute<{ id: string }>(sql`select cadastrar_arena(${id}, ${name}, ${plan}, ${nome}, ${slug}, ${cnpj ?? null}, ${endereco ?? null}, ${contato_privacidade ?? null}) as id`),
      );
      if (!arena) throw new Error("no arena");
      const token = await inviteFirstManager(tx, arena.id, gestor);
      return { arena: await readArena(tx, arena.id), token };
    });
    await countInvite(tx, env, gestor, asking);
    return made;
  });
}

/** What is absent stays as it is. With `gestor`, all or nothing too, and `token` is the one of the new invite. */
export function correctArena(
  db: Db,
  env: Env,
  asking: Asking,
  id: string,
  { cnpj, endereco, contato_privacidade, gestor }: z.output<typeof arenaCorrection>,
): Promise<{ arena: Arena; token: string | null }> {
  return withContext(db, { contaId: asking.contaId }, async (tx) => {
    const made = await asNexa(tx, async () => {
      const [saved] = await tx.execute<{ achou: boolean }>(sql`select corrigir_arena(${id}, ${cnpj ?? null}, ${endereco ?? null}, ${contato_privacidade ?? null}) as achou`);
      if (!saved?.achou) throw new Refusal(NO_ARENA);
      const token = gestor ? await inviteFirstManager(tx, id, gestor) : null;
      return { arena: await readArena(tx, id), token };
    });
    if (gestor) await countInvite(tx, env, gestor, asking);
    return made;
  });
}

/**
 * For someone who lost the e-mail, or whose e-mail another person changed: whoever did that knows the password, so it stops
 * too. Nexa never sets one. The person makes another in the recovery, with the new e-mail. An account of Nexa is not
 * changed here, and is like one that does not exist.
 */
export async function changeLostEmail(
  db: Db,
  env: Env,
  { contaId, ip }: Asking,
  { email_atual, email_novo, motivo, codigo }: z.output<typeof lostEmailChange>,
): Promise<void> {
  if (email_novo === email_atual) throw new Refusal({ codigo: "validacao", mensagem: "Confira os campos.", campos: { email_novo: "Use um e-mail diferente do atual." } });
  // Before looking for the account: a session alone must not find out which ones exist.
  await confirmSecondFactor(db, env, contaId, codigo, ip);
  await withContext(db, { contaId }, async (tx) => {
    // It also holds the account: a sign-in at this same moment waits, and then finds another password.
    const [conta] = await refusing({ user_email_key: refusals.email_de_outra_conta }, () =>
      tx
        .update(user)
        .set({ email: email_novo })
        .where(and(eq(user.email, email_atual), user.emailVerified, not(user.admin_nexa)))
        .returning({ id: user.id }),
    );
    if (!conta) throw new Refusal(NO_ACCOUNT);
    // No password matches an empty hash.
    await replacePassword(tx, env, conta.id, "");
    // The address of the request is of whoever works at Nexa, not of the person.
    await record(tx, conta.id, null, "email_trocado");
    await asNexa(tx, () => tx.execute(sql`select registrar_troca_email(${conta.id}, ${motivo})`));
  });
}
