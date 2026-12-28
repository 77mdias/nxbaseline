import { makeSignature } from "better-auth/crypto";
import { and, eq, notInArray } from "drizzle-orm";
import type * as z from "zod/mini";
import { type AccessAnswer, refusals, type secondFactor } from "@/contracts/acesso";
import { authIn } from "../../auth";
import { guarded } from "../../auth/attempts";
import { dropMark, findMark, saveMark } from "../../auth/codes";
import { secretOf } from "../../auth/hash";
import { type OpenSession, openSession } from "../../auth/session";
import { type Db, type Tx, withContext } from "../../db";
import { session } from "../../db/schema";
import type { Env } from "../../env";
import { NO_SESSION, Refusal } from "../../refusal";
import { lockAccount, realEmail, record } from "./conta";

type Answer = AccessAnswer<"POST /2fa">;
type Api = ReturnType<typeof authIn>["api"];

/** What Better Auth says when the guess is wrong. */
const WRONG: Record<string, Refusal["erro"]> = {
  INVALID_PASSWORD: refusals.senha_do_gestor,
  INVALID_CODE: refusals.codigo_do_aplicativo,
  INVALID_BACKUP_CODE: refusals.codigo_reserva,
};

/**
 * Better Auth only handles the second factor of who has a session, and here there is none yet: it gets one that never
 * leaves this transaction. Turning the second factor on replaces it, so what goes away is every session that was not there.
 */
async function asSignedIn<T>(tx: Tx, env: Env, contaId: string, run: (api: Api, headers: Headers) => Promise<T>): Promise<T> {
  const auth = authIn(tx, env);
  const { internalAdapter, authCookies } = await auth.$context;
  const before = await tx.select({ id: session.id }).from(session).where(eq(session.userId, contaId));
  const { token } = await internalAdapter.createSession(contaId);
  const signed = encodeURIComponent(`${token}.${await makeSignature(token, secretOf(env, "BETTER_AUTH_SECRET"))}`);
  try {
    const result = await run(auth.api, new Headers({ cookie: `${authCookies.sessionToken.name}=${signed}` }));
    await tx.delete(session).where(and(eq(session.userId, contaId), notInArray(session.id, before.map(({ id }) => id))));
    return result;
  } catch (error) {
    const refusal = WRONG[(error as { body?: { code?: string } } | null)?.body?.code ?? ""];
    throw refusal ? new Refusal(refusal) : error;
  }
}

/** The code the authenticator app shows now, good only once. Call it with the account held, or two at once would both pass. */
async function spendAppCode(tx: Tx, env: Env, contaId: string, codigo: string): Promise<void> {
  const used = ["codigo_usado", contaId, codigo] as const;
  // Better Auth takes the code of the step before and of the one after: without this, one seen by someone would work again.
  if (await findMark(tx, env, used)) throw new Refusal(refusals.codigo_do_aplicativo);
  await asSignedIn(tx, env, contaId, (api, headers) => api.verifyTOTP({ body: { code: codigo }, headers }));
  await saveMark(tx, env, used, contaId, 2);
}

/**
 * Before something serious, from who is already at the panel: a session left open is not enough (A-76). It counts errors
 * with the ones of the sign-in, and saves by itself, so the code stays spent whatever comes of what follows.
 */
export function confirmSecondFactor(db: Db, env: Env, contaId: string, codigo: string, ip: string): Promise<void> {
  return guarded(db, env, { parts: ["segundo_fator", contaId] }, ip, () =>
    withContext(db, {}, async (tx) => {
      await lockAccount(tx, contaId);
      await spendAppCode(tx, env, contaId, codigo);
    }),
  );
}

/**
 * `token` is what the person got after the right password. It is good for all the steps, until the session opens. `ligado` is
 * who has to be told that the second factor is now on, after it is saved.
 */
export async function passSecondFactor(
  db: Db,
  env: Env,
  token: string | undefined,
  pedido: z.output<typeof secondFactor>,
  ip: string,
  nexa: boolean,
): Promise<{ resposta: Answer; sessao?: OpenSession; ligado?: string | null }> {
  const mark = ["segundo_fator", token ?? ""] as const;
  const contaId = token ? await withContext(db, { readOnly: true }, (tx) => findMark(tx, env, mark)) : null;
  if (!contaId) throw new Refusal(NO_SESSION);

  return guarded(db, env, { parts: [pedido.acao === "ligar" ? "senha" : "segundo_fator", contaId] }, ip, () =>
    withContext(db, { contaId }, async (tx) => {
      const conta = await lockAccount(tx, contaId);
      if (conta.nexa !== nexa || !(await findMark(tx, env, mark))) throw new Refusal(NO_SESSION);

      if (pedido.acao === "ligar") {
        // Whoever only has the password must not put another phone in the place of the one that is there.
        if (conta.segundoFator) throw new Refusal(refusals.segundo_fator_ligado);
        const made = await asSignedIn(tx, env, contaId, (api, headers) => api.enableTwoFactor({ body: { password: pedido.senha }, headers }));
        if (made.method !== "totp") throw new Error("unexpected second factor");
        return { resposta: { passo: "escanear", uri: made.totpURI, codigos_reserva: made.backupCodes } };
      }

      if (pedido.acao === "confirmar") {
        await spendAppCode(tx, env, contaId, pedido.codigo);
      } else {
        // The codes are already shown before the first confirmation, and must not stand in for it.
        if (!conta.segundoFator) throw new Refusal(refusals.codigo_reserva);
        await asSignedIn(tx, env, contaId, (api, headers) => api.verifyBackupCode({ body: { code: pedido.codigo_reserva }, headers }));
      }

      await dropMark(tx, env, mark);
      const sessao = await openSession(tx, env, contaId, { ip: ip || null, nexa: true });
      await record(tx, contaId, ip || null, "entrada");
      return { resposta: { passo: "pronto", vinculos: [], provisoria_gerada_em: null }, sessao, ligado: conta.segundoFator ? null : realEmail(conta) };
    }),
  );
}
