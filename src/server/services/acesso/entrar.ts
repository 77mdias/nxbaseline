import { and, eq, inArray, sql } from "drizzle-orm";
import { readLogin, refusals, type signIn } from "@/contracts/acesso";
import type * as z from "zod/mini";
import { guarded } from "../../auth/attempts";
import { verifyPassword } from "../../auth/password";
import { linksOf, openSession } from "../../auth/session";
import { type Db, withContext } from "../../db";
import { session, user } from "../../db/schema";
import type { Env } from "../../env";
import { Refusal } from "../../refusal";
import { type Entry, findAccount, letIn, lockAccount, record } from "./conta";

export async function findArena(db: Db, slug: string): Promise<{ id: string; nome: string }> {
  const [arena] = await db.execute<{ id: string; nome: string }>(sql`select id, nome from arena_por_slug(${slug})`);
  if (!arena) throw new Refusal(refusals.arena);
  return arena;
}

/**
 * Whoever has no account goes through the same steps as who typed a wrong password: one count, one hash, one answer. At the
 * panel (`nexa`) an account of an arena is no account, and in the app neither is one of Nexa.
 */
export async function enter(db: Db, env: Env, { arena: slug, login: typed, senha }: z.output<typeof signIn>, ip: string, nexa: boolean): Promise<Entry> {
  const arena = slug === undefined ? undefined : await findArena(db, slug);
  const login = readLogin(typed, slug);
  // A phone counts apart in each arena: errors in one never show in another.
  const parts = login?.email ? ["entrar", login.email] : ["entrar", slug ?? "", login?.telefone ?? typed.trim().toLowerCase()];

  return guarded(db, env, { parts }, ip, async () => {
    const found =
      login &&
      (await withContext(db, { arenaId: arena?.id, readOnly: true }, (tx) =>
        findAccount(tx, and(eq(user.admin_nexa, nexa), login.email ? and(eq(user.email, login.email), user.emailVerified) : eq(user.id, sql`conta_por_telefone(${login.telefone})`))),
      ));
    const wrong = new Refusal(arena ? refusals.credencial_na_arena : refusals.credencial);
    if (!(await verifyPassword(found?.senha, senha)) || !found) throw wrong;

    return withContext(db, {}, async (tx) => {
      const conta = await lockAccount(tx, found.id);
      // It changed while the hash was being calculated.
      if (conta.senha !== found.senha || conta.nexa !== nexa) throw wrong;
      const links = await linksOf(tx, conta.id);
      if (arena && !links.some(({ arena_id }) => arena_id === arena.id)) throw new Refusal(refusals.sem_vinculo);
      if (!conta.trocarSenha) return letIn(tx, env, conta, ip || null, links);

      if (!conta.provisoriaVale) throw new Refusal(refusals.provisoria_vencida);
      await tx.update(user).set({ provisoria_usada_em: sql`now()` }).where(eq(user.id, conta.id));
      const sessao = await openSession(tx, env, conta.id, { ip: ip || null, until: conta.provisoriaExpiraEm });
      await record(tx, conta.id, ip || null, "entrada");
      return { resposta: { passo: "trocar_senha" }, sessao };
    });
  });
}

export function leave(db: Db, token: string, ip: string, nexa: boolean): Promise<void> {
  return withContext(db, {}, async (tx) => {
    const ofThisAddress = inArray(session.userId, tx.select({ id: user.id }).from(user).where(eq(user.admin_nexa, nexa)));
    const [ended] = await tx.delete(session).where(and(eq(session.token, token), ofThisAddress)).returning({ conta: session.userId });
    if (ended) await record(tx, ended.conta, ip || null, "saida");
  });
}
