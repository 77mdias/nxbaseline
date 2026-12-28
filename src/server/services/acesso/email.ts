import { eq } from "drizzle-orm";
import type * as z from "zod/mini";
import { type emailChange, type emailCodeRequest, maskEmail, refusals } from "@/contracts/acesso";
import { replacePassword } from "../../auth";
import { countMessage, guarded } from "../../auth/attempts";
import { createCode, findCode, type Purpose, spendCode } from "../../auth/codes";
import { hashPassword, verifyPassword } from "../../auth/password";
import { type OpenSession, openSession, type Session } from "../../auth/session";
import { type Db, withContext } from "../../db";
import { user } from "../../db/schema";
import { sendEmailTo } from "../../email";
import type { Env } from "../../env";
import { Refusal } from "../../refusal";
import { checkNewPassword, findAccount, lockAccount, realEmail, record } from "./conta";
import { emailCode, emailTaken } from "./mensagens";

/** The code only goes out after the current password, so an open session alone does not take the account. */
export async function sendEmailCode(
  db: Db,
  env: Env,
  { contaId, email: current }: Session,
  { senha_atual, email }: z.output<typeof emailCodeRequest>,
  ip: string,
): Promise<{ enviado_para: string }> {
  await guarded(db, env, { parts: ["senha", contaId] }, ip, async () => {
    const conta = await findAccount(db, eq(user.id, contaId));
    if (!(await verifyPassword(conta?.senha, senha_atual))) throw new Refusal(refusals.senha_atual);
  });
  if (email === current) throw new Refusal(refusals.mesmo_email);
  await countMessage(db, env, [["email", email], ["conta", contaId]], ip);

  // The same work and the same answer whether or not the e-mail is of another account: only the message differs. In that
  // case nobody ever sees the code, and it would not work either.
  const message = await withContext(db, {}, async (tx) => {
    const [taken] = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
    const code = await createCode(tx, env, ["confirmar_email", contaId, email], contaId);
    return taken ? emailTaken() : emailCode(code);
  });
  await sendEmailTo(env, { to: email, ...message }).catch(() => {
    throw new Refusal({ codigo: "envio_indisponivel", mensagem: "Não deu para enviar a mensagem. Tente de novo em alguns minutos." });
  });
  return { enviado_para: maskEmail(email) };
}

/** `antigo` is who has to be told about the change, after it is saved. */
export function changeEmail(
  db: Db,
  env: Env,
  { contaId }: Session,
  { email, codigo, senha }: z.output<typeof emailChange>,
  ip: string,
): Promise<{ sessao: OpenSession; antigo: string | null }> {
  const purpose: Purpose = ["confirmar_email", contaId, email];
  return guarded(db, env, { parts: ["codigo", ...purpose], sliding: true }, ip, () =>
    withContext(db, {}, async (tx) => {
      const code = await findCode(tx, env, purpose, codigo);
      if (!code) throw new Refusal(refusals.codigo);
      const conta = await lockAccount(tx, contaId);
      await checkNewPassword(tx, conta, senha, { email });
      if (!(await spendCode(tx, code.id))) throw new Refusal(refusals.codigo);
      await claimEmail(() => tx.update(user).set({ email, emailVerified: true, trocar_senha: false }).where(eq(user.id, contaId)));
      await replacePassword(tx, env, contaId, await hashPassword(senha));
      await record(tx, contaId, ip || null, "email_trocado", "senha_trocada");
      return { sessao: await openSession(tx, env, contaId, { ip: ip || null, nexa: conta.nexa }), antigo: realEmail(conta) };
    }),
  );
}

/** Another account may have taken the e-mail after the code went out: it looks like a wrong code. */
export async function claimEmail<T>(save: () => PromiseLike<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    const { code, constraint_name } = ((error as Error).cause ?? error) as { code?: string; constraint_name?: string };
    if (code === "23505" && constraint_name === "user_email_key") throw new Refusal(refusals.codigo);
    throw error;
  }
}
