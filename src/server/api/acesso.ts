import { isIP } from "node:net";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import {
  type AccessAnswer,
  type AccessRoute,
  emailChange,
  emailCodeRequest,
  maskEmail,
  newPasswordRequest,
  recoveryRequest,
  refusals,
  secondFactor,
  signIn,
} from "@/contracts/acesso";
import { countMessage, networkOf } from "../auth/attempts";
import { dropCookies, giveSecondFactor, giveSession, readSession, secondFactorToken, sessionToken, toLink } from "../auth/session";
import { type Db, withDb } from "../db";
import { sendEmailTo } from "../email";
import type { ApiEnv } from "../env";
import { log } from "../log";
import { Refusal } from "../refusal";
import type { Entry } from "../services/acesso/conta";
import { changeEmail, prepareEmailCode } from "../services/acesso/email";
import { enter, findArena, leave } from "../services/acesso/entrar";
import { emailChanged } from "../services/acesso/mensagens";
import { passSecondFactor } from "../services/acesso/segundo-fator";
import { recover, replaceProvisional, sendRecoveryCode } from "../services/acesso/senha";
import { requireRole } from "./access";
import { readBody, smallBody } from "./body";

export const acesso = new Hono<ApiEnv>();

/** The route in the contract fixes what may be answered. */
const answer = <R extends AccessRoute>(c: Context, _route: R, body: AccessAnswer<R>) => c.json(body);

/** Cloudflare always sends it. Without it, in development, everyone shares one count. */
function addressOf(c: Context): string {
  const address = c.req.header("CF-Connecting-IP") ?? "";
  // `%` is the name of a network card, which no address from outside has.
  return isIP(address) && !address.includes("%") ? address : "";
}

const onAccounts = <T>(c: Context<ApiEnv>, run: (db: Db) => Promise<T>) => withDb(c.env.DB_AUTH, run);

/**
 * Every message goes out this way, after what it is about is saved: whether it arrived never changes the answer. The error
 * may quote an address, so only that it happened is logged.
 */
function later(c: Context<ApiEnv>, evento: string, work: Promise<unknown>): void {
  c.executionCtx.waitUntil(work.catch(() => log({ evento, resultado: "falhou" })));
}

/** In front of everything that costs a hash. The count that decides is the one of the database. */
const limitByAddress: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const { success } = await c.env.ENTRY_LIMIT_IP.limit({ key: networkOf(addressOf(c)) });
  // The binding does not tell how long is left, so this is its whole period.
  if (!success) throw new Refusal(refusals.tentativas, 60);
  await next();
};

async function answerEntry(c: Context<ApiEnv>, entry: Entry) {
  if ("sessao" in entry) await giveSession(c, entry.sessao);
  else giveSecondFactor(c, entry.segundoFator);
  return entry.resposta;
}

acesso.get("/:arena/publico", requireRole("publico"), async (c) => {
  const slug = c.req.param("arena");
  const { nome } = await onAccounts(c, (db) => findArena(db, slug));
  return answer(c, "GET /:arena/publico", { arena: { slug, nome } });
});

acesso.post("/entrar", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const pedido = await readBody(c, signIn);
  const entry = await onAccounts(c, (db) => enter(db, c.env, pedido, addressOf(c)));
  return answer(c, "POST /entrar", await answerEntry(c, entry));
});

acesso.post("/sair", requireRole("publico"), async (c) => {
  const token = await sessionToken(c);
  if (token) await onAccounts(c, (db) => leave(db, token, addressOf(c)));
  dropCookies(c);
  return answer(c, "POST /sair", { ok: true });
});

acesso.post("/senha/codigo", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const { email } = await readBody(c, recoveryRequest);
  await onAccounts(c, (db) => countMessage(db, c.env, [["email", email]], addressOf(c)));
  // Neither the time nor a failure may tell that there is an account: all the rest happens after the answer.
  later(c, "codigo_recuperar", sendRecoveryCode(c.env, email));
  return answer(c, "POST /senha/codigo", { ok: true });
});

acesso.post("/senha/nova", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const pedido = await readBody(c, newPasswordRequest);
  const sessao = pedido.como === "provisoria" ? await readSession(c) : null;
  const entry = await onAccounts(c, (db) =>
    pedido.como === "codigo" ? recover(db, c.env, pedido, addressOf(c)) : replaceProvisional(db, c.env, sessao, pedido.senha, addressOf(c)),
  );
  return answer(c, "POST /senha/nova", await answerEntry(c, entry));
});

acesso.post("/2fa", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const pedido = await readBody(c, secondFactor);
  const { resposta, sessao } = await onAccounts(c, (db) => passSecondFactor(db, c.env, secondFactorToken(c), pedido, addressOf(c)));
  if (sessao) await giveSession(c, sessao);
  return answer(c, "POST /2fa", resposta);
});

acesso.get("/eu", requireRole("conta"), (c) => {
  const { email, vinculos } = c.var.sessao;
  // One line for each arena, however many roles the person has there.
  const phones = new Map(vinculos.flatMap(({ slug, arena, telefone }) => (telefone ? [[slug, { arena: { slug, nome: arena }, telefone }]] : [])));
  return answer(c, "GET /eu", { email, telefones: [...phones.values()] });
});

acesso.get("/eu/vinculos", requireRole("conta"), (c) => answer(c, "GET /eu/vinculos", { vinculos: c.var.sessao.vinculos.map(toLink) }));

acesso.post("/eu/email/codigo", requireRole("conta"), limitByAddress, smallBody, async (c) => {
  const pedido = await readBody(c, emailCodeRequest);
  const message = await onAccounts(c, (db) => prepareEmailCode(db, c.env, c.var.sessao, pedido, addressOf(c)));
  later(c, "codigo_confirmar_email", sendEmailTo(c.env, { to: pedido.email, ...message }));
  return answer(c, "POST /eu/email/codigo", { enviado_para: maskEmail(pedido.email) });
});

acesso.put("/eu/email", requireRole("conta"), limitByAddress, smallBody, async (c) => {
  const pedido = await readBody(c, emailChange);
  const { sessao, antigo } = await onAccounts(c, (db) => changeEmail(db, c.env, c.var.sessao, pedido, addressOf(c)));
  // Here and not through the queue, which would keep the address.
  if (antigo) later(c, "aviso_email_trocado", sendEmailTo(c.env, { to: antigo, ...emailChanged() }));
  await giveSession(c, sessao);
  return answer(c, "PUT /eu/email", { ok: true });
});
