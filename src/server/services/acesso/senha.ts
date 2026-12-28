import { and, eq } from "drizzle-orm";
import type * as z from "zod/mini";
import { type newPasswordRequest, refusals } from "@/contracts/acesso";
import { replacePassword } from "../../auth";
import { guarded } from "../../auth/attempts";
import { createCode, findCode, type Purpose, spendCode } from "../../auth/codes";
import { hashPassword } from "../../auth/password";
import { isOpen, type Session } from "../../auth/session";
import { type Db, withContext, withDb } from "../../db";
import { user } from "../../db/schema";
import { sendEmailTo } from "../../email";
import type { Env } from "../../env";
import { NO_SESSION, Refusal } from "../../refusal";
import { checkNewPassword, type Entry, letIn, lockAccount, provisionalMadeAt, record } from "./conta";
import { recoveryCode } from "./mensagens";

/** Runs after the answer: only here it matters whether the e-mail has an account. */
export async function sendRecoveryCode(env: Env, email: string): Promise<void> {
  const code = await withDb(env.DB_AUTH, (db) =>
    withContext(db, {}, async (tx) => {
      const [conta] = await tx.select({ id: user.id }).from(user).where(and(eq(user.email, email), user.emailVerified));
      return conta && createCode(tx, env, ["recuperar", email], conta.id);
    }),
  );
  if (code) await sendEmailTo(env, { to: email, ...recoveryCode(code) });
}

type NewPassword = z.output<typeof newPasswordRequest>;

export function recover(db: Db, env: Env, { email, codigo, senha }: Extract<NewPassword, { como: "codigo" }>, ip: string): Promise<Entry> {
  const purpose: Purpose = ["recuperar", email];
  return guarded(db, env, { parts: ["codigo", ...purpose], sliding: true }, ip, () =>
    withContext(db, {}, async (tx) => {
      const code = await findCode(tx, env, purpose, codigo);
      if (!code?.conta_id) throw new Refusal(refusals.codigo);
      const conta = await lockAccount(tx, code.conta_id);
      await checkNewPassword(tx, conta, senha);
      if (!(await spendCode(tx, code.id))) throw new Refusal(refusals.codigo);
      await replacePassword(tx, env, conta.id, await hashPassword(senha));
      await record(tx, conta.id, ip || null, "senha_trocada");
      return letIn(tx, env, conta, ip || null);
    }),
  );
}

/** The session of a temporary password opens nothing but this. */
export function replaceProvisional(db: Db, env: Env, sessao: Session | null, senha: string, ip: string): Promise<Entry> {
  return withContext(db, {}, async (tx) => {
    if (!sessao?.trocarSenha) throw new Refusal(NO_SESSION);
    const conta = await lockAccount(tx, sessao.contaId);
    // The manager may have made another one since the session was read, which ends it.
    if (!conta.trocarSenha || !(await isOpen(tx, sessao))) throw new Refusal(NO_SESSION);
    await checkNewPassword(tx, conta, senha);
    await replacePassword(tx, env, conta.id, await hashPassword(senha));
    await record(tx, conta.id, ip || null, "senha_trocada");
    const entry = await letIn(tx, env, conta, ip || null);
    return entry.resposta.passo === "pronto" ? { ...entry, resposta: { ...entry.resposta, provisoria_gerada_em: provisionalMadeAt(conta) } } : entry;
  });
}
