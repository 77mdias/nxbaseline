import { and, eq, type SQL, sql } from "drizzle-orm";
import { PROVISIONAL_HOURS, refusals, type PasswordProfile, type SignInAnswer } from "@/contracts/acesso";
import { saveMark } from "../../auth/codes";
import { passwordProblem } from "../../auth/password-rules";
import { verifyPassword } from "../../auth/password";
import { type ArenaLink, linksOf, type OpenSession, openSession, SECOND_FACTOR_MINUTES, toLink } from "../../auth/session";
import type { Db, Tx } from "../../db";
import { account, registros_acesso, user } from "../../db/schema";
import type { Env } from "../../env";
import { NO_SESSION, Refusal } from "../../refusal";

const accountFields = {
  id: user.id,
  email: user.email,
  confirmado: user.emailVerified,
  senha: account.password,
  nexa: user.admin_nexa,
  segundoFator: user.twoFactorEnabled,
  trocarSenha: user.trocar_senha,
  provisoriaExpiraEm: user.provisoria_expira_em,
  /** Checked when it is used, and not only when it is made: the time, the only use, and an e-mail confirmed since then. */
  provisoriaVale: sql<boolean>`${user.trocar_senha} and not ${user.emailVerified} and ${user.provisoria_usada_em} is null
    and coalesce(${user.provisoria_expira_em} > now(), false)`,
};

export async function findAccount(db: Db | Tx, where: SQL | undefined) {
  const [found] = await db
    .select(accountFields)
    .from(user)
    .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "credential")))
    .where(where);
  return found;
}
export type Account = NonNullable<Awaited<ReturnType<typeof findAccount>>>;

/**
 * Holds the account until the end of the transaction. Whatever opens a session or changes a password takes this lock
 * first, so a sign-in with the old password never leaves a session behind the change.
 */
export async function lockAccount(tx: Tx, contaId: string): Promise<Account> {
  await tx.select({ id: user.id }).from(user).where(eq(user.id, contaId)).for("no key update");
  const found = await findAccount(tx, eq(user.id, contaId));
  if (!found) throw new Refusal(NO_SESSION);
  return found;
}

export const realEmail = ({ email, confirmado }: Account): string | null => (confirmado ? email : null);

/** Call it only after the right code. It refuses without spending the code. */
export async function checkNewPassword(
  tx: Tx,
  conta: Account,
  senha: string,
  { email = realEmail(conta), arenas = [] }: { email?: string | null; arenas?: string[] } = {},
): Promise<void> {
  const links = await linksOf(tx, conta.id);
  const perfil: PasswordProfile = conta.nexa ? "nexa" : links.some(({ papel }) => papel === "gestor") ? "gestor" : "pessoa";
  const problem = passwordProblem(senha, { perfil, email, arenas: [...arenas, ...links.map(({ arena }) => arena), ...links.map(({ slug }) => slug)] });
  if (problem) throw new Refusal(refusals[problem]);
  if (await verifyPassword(conta.senha, senha)) throw new Refusal(refusals.senha_repetida);
}

/** Before something serious, from who is already in. */
export async function checkOwnPassword(db: Db, contaId: string, senha: string): Promise<void> {
  const conta = await findAccount(db, eq(user.id, contaId));
  if (!(await verifyPassword(conta?.senha, senha))) throw new Refusal(refusals.senha_do_gestor);
}

type Event = (typeof registros_acesso.$inferInsert)["evento"];

/** The access log the law asks for. */
export async function record(tx: Tx, contaId: string, ip: string | null, ...events: Event[]): Promise<void> {
  await tx.insert(registros_acesso).values(events.map((evento) => ({ conta_id: contaId, evento, ip })));
}

/** What a route answers and the cookie that goes with it, given only after the transaction is saved. */
export type Entry = { resposta: SignInAnswer; sessao: OpenSession } | { resposta: SignInAnswer; segundoFator: string };

/** Lets in whoever proved to own the account. A Nexa account still owes the second factor, so it gets no session here. */
export async function letIn(tx: Tx, env: Env, conta: Account, ip: string | null, links?: ArenaLink[]): Promise<Entry> {
  if (conta.nexa) {
    const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    await saveMark(tx, env, ["segundo_fator", token], conta.id, SECOND_FACTOR_MINUTES);
    return { resposta: { passo: "segundo_fator", configurado: conta.segundoFator }, segundoFator: token };
  }
  const vinculos = links ?? (await linksOf(tx, conta.id));
  const sessao = await openSession(tx, env, conta.id, { ip });
  await record(tx, conta.id, ip, "entrada");
  return { resposta: { passo: "pronto", vinculos: vinculos.map(toLink), provisoria_gerada_em: null }, sessao };
}

/** When the manager made the temporary password that the person has just replaced. */
export const provisionalMadeAt = ({ provisoriaExpiraEm }: Account): string | null =>
  provisoriaExpiraEm && new Date(provisoriaExpiraEm.getTime() - PROVISIONAL_HOURS * 60 * 60 * 1000).toISOString();
