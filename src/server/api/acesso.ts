import { type Context, Hono } from "hono";
import {
  emailChange,
  emailCodeRequest,
  inviteAnswer,
  inviteCodeRequest,
  managerInviteAnswer,
  maskEmail,
  newManager,
  newPasswordRequest,
  personInvite,
  recoveryRequest,
  ROLES,
  secondFactor,
  signIn,
} from "@/contracts/acesso";
import { atNexa } from "../address";
import { countMessage, guarded } from "../auth/attempts";
import { dropCookies, giveSecondFactor, giveSession, readSession, secondFactorToken, sessionToken, toLink } from "../auth/session";
import { type Tx, withContext, withDb } from "../db";
import { sendEmailTo } from "../email";
import type { ApiEnv } from "../env";
import { notifyManagers } from "../queues/aviso-gestor";
import { checkOwnPassword, type Entry } from "../services/acesso/conta";
import { acceptInvite, inviteLink, openInvite, prepareInviteCode } from "../services/acesso/convite";
import { changeEmail, prepareEmailCode } from "../services/acesso/email";
import { enter, findArena, leave } from "../services/acesso/entrar";
import { inviteManager, invitePerson, listTeam, makeProvisional, personOfInvite, promote, removeManager } from "../services/acesso/equipe";
import { emailChanged, managerInvite, nexaAccountChanged } from "../services/acesso/mensagens";
import { showPrivacy } from "../services/acesso/privacidade";
import { passSecondFactor } from "../services/acesso/segundo-fator";
import { recover, replaceProvisional, sendRecoveryCode } from "../services/acesso/senha";
import { requireRole } from "./access";
import { readBody, smallBody } from "./body";
import { addressOf, answer, idOrNobody, later, limitByAddress, onAccounts } from "./request";

export const acesso = new Hono<ApiEnv>();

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
  const entry = await onAccounts(c, (db) => enter(db, c.env, pedido, addressOf(c), atNexa(c)));
  return answer(c, "POST /entrar", await answerEntry(c, entry));
});

acesso.post("/sair", requireRole("publico"), async (c) => {
  const token = await sessionToken(c);
  if (token) await onAccounts(c, (db) => leave(db, token, addressOf(c), atNexa(c)));
  dropCookies(c);
  return answer(c, "POST /sair", { ok: true });
});

acesso.post("/senha/codigo", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const { email } = await readBody(c, recoveryRequest);
  await onAccounts(c, (db) => countMessage(db, c.env, [["email", email]], addressOf(c)));
  // Neither the time nor a failure may tell that there is an account: all the rest happens after the answer.
  later(c, "codigo_recuperar", sendRecoveryCode(c.env, email, atNexa(c)));
  return answer(c, "POST /senha/codigo", { ok: true });
});

acesso.post("/senha/nova", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const pedido = await readBody(c, newPasswordRequest);
  const sessao = pedido.como === "provisoria" ? await readSession(c) : null;
  const entry = await onAccounts(c, (db) =>
    pedido.como === "codigo" ? recover(db, c.env, pedido, addressOf(c), atNexa(c)) : replaceProvisional(db, c.env, sessao, pedido.senha, addressOf(c)),
  );
  if (pedido.como === "codigo" && atNexa(c)) later(c, "aviso_conta_nexa", sendEmailTo(c.env, { to: pedido.email, ...nexaAccountChanged("senha") }));
  return answer(c, "POST /senha/nova", await answerEntry(c, entry));
});

acesso.post("/2fa", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const pedido = await readBody(c, secondFactor);
  const { resposta, sessao, ligado } = await onAccounts(c, (db) => passSecondFactor(db, c.env, secondFactorToken(c), pedido, addressOf(c), atNexa(c)));
  if (ligado) later(c, "aviso_conta_nexa", sendEmailTo(c.env, { to: ligado, ...nexaAccountChanged("segundo_fator") }));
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
  if (antigo) later(c, "aviso_email_trocado", sendEmailTo(c.env, { to: antigo, ...(c.var.sessao.nexa ? nexaAccountChanged("email") : emailChanged()) }));
  await giveSession(c, sessao);
  return answer(c, "PUT /eu/email", { ok: true });
});

acesso.get("/:arena/privacidade", requireRole(...ROLES), async (c) =>
  answer(c, "GET /:arena/privacidade", await inArena(c, c.var.acesso.arenaId, showPrivacy, true)),
);

// ---- Invites --------------------------------------------------------------

acesso.get("/:arena/convites/:token", requireRole("publico"), limitByAddress, async (c) => {
  const { arena, token } = c.req.param();
  const invite = await onAccounts(c, (db) => openInvite(db, arena, token));
  return answer(c, "GET /:arena/convites/:token", { arena: { slug: arena, nome: invite.arena.nome }, papel: invite.papel, telefone: invite.telefone });
});

acesso.post("/:arena/convites/:token/codigo", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const { arena, token } = c.req.param();
  const pedido = await readBody(c, inviteCodeRequest);
  const sessao = pedido.email ? null : await readSession(c);
  const link = inviteLink(c.env, arena, token);
  const message = await onAccounts(c, async (db) =>
    prepareInviteCode(db, c.env, await openInvite(db, arena, token), sessao, pedido, { ip: addressOf(c), link }),
  );
  later(c, "codigo_convite", sendEmailTo(c.env, message));
  return answer(c, "POST /:arena/convites/:token/codigo", { enviado_para: maskEmail(message.to) });
});

acesso.post("/:arena/convites/:token", requireRole("publico"), limitByAddress, smallBody, async (c) => {
  const { arena, token } = c.req.param();
  const { invite, vinculo, sessao } = await onAccounts(c, async (db) => {
    const open = await openInvite(db, arena, token);
    const pedido = open.papel === "gestor" ? await readBody(c, managerInviteAnswer) : await readBody(c, inviteAnswer);
    const who = pedido.como === "conta" ? await readSession(c) : null;
    return { invite: open, ...(await acceptInvite(db, c.env, open, who, pedido, addressOf(c))) };
  });
  if (vinculo.papel === "gestor") {
    const tell = async () => {
      const pessoa = await inArena(c, invite.arena.id, (tx) => personOfInvite(tx, invite.hash));
      if (pessoa) await notifyManagers(c.env, invite.arena.id, pessoa);
    };
    later(c, "aviso_gestor", tell());
  }
  await giveSession(c, sessao);
  return answer(c, "POST /:arena/convites/:token", { vinculo });
});

// ---- What a manager does with the access of others ------------------------

/** In the arena of the path, as the role that only sees that arena. */
const inArena = <T>(c: Context<ApiEnv>, arenaId: string, run: (tx: Tx) => Promise<T>, readOnly = false) =>
  withDb(c.env.DB_APP, (db) => withContext(db, { arenaId, contaId: c.var.sessao?.contaId, readOnly }, run));

const asking = (c: Context<ApiEnv>) => ({ arenaId: c.var.acesso.arenaId, contaId: c.var.sessao.contaId });

acesso.post("/:arena/gestor/pessoas/:id/convite", requireRole("gestor"), smallBody, async (c) => {
  const pedido = await readBody(c, personInvite);
  const { arena, id } = c.req.param();
  const { token, expira_em } = await inArena(c, c.var.acesso.arenaId, (tx) => invitePerson(tx, asking(c), idOrNobody(id), pedido));
  return answer(c, "POST /:arena/gestor/pessoas/:id/convite", { link: inviteLink(c.env, arena, token), expira_em: expira_em.toISOString() });
});

acesso.post("/:arena/gestor/pessoas/:id/senha-provisoria", requireRole("gestor"), limitByAddress, async (c) => {
  const id = idOrNobody(c.req.param("id"));
  return answer(c, "POST /:arena/gestor/pessoas/:id/senha-provisoria", await inArena(c, c.var.acesso.arenaId, (tx) => makeProvisional(tx, id)));
});

acesso.get("/:arena/gestor/equipe", requireRole("gestor"), async (c) =>
  answer(c, "GET /:arena/gestor/equipe", await inArena(c, c.var.acesso.arenaId, (tx) => listTeam(tx, c.var.sessao.contaId), true)),
);

acesso.post("/:arena/gestor/equipe", requireRole("gestor"), limitByAddress, smallBody, async (c) => {
  const pedido = await readBody(c, newManager);
  const who = asking(c);
  await onAccounts(c, (db) => guarded(db, c.env, { parts: ["senha", who.contaId] }, addressOf(c), () => checkOwnPassword(db, who.contaId, pedido.senha)));

  if (pedido.acao === "promover") {
    const { eu } = await inArena(c, who.arenaId, (tx) => promote(tx, who, pedido.pessoa_id));
    later(c, "aviso_gestor", notifyManagers(c.env, who.arenaId, pedido.pessoa_id, eu));
  } else {
    // Before anything is saved: past the limit, the invite that is open stays good.
    await onAccounts(c, (db) => countMessage(db, c.env, [["email", pedido.email], ["conta", who.contaId]], addressOf(c)));
    const { arena, token } = await inArena(c, who.arenaId, (tx) => inviteManager(tx, who, pedido));
    // Here and not through the queue, which would keep the link and the address.
    later(c, "convite_gestor", sendEmailTo(c.env, { to: pedido.email, ...managerInvite(arena, inviteLink(c.env, c.req.param("arena"), token)) }));
  }
  return answer(c, "POST /:arena/gestor/equipe", { ok: true });
});

acesso.delete("/:arena/gestor/equipe/:pessoa_id", requireRole("gestor"), async (c) => {
  const id = idOrNobody(c.req.param("pessoa_id"));
  const sem_acesso = await inArena(c, c.var.acesso.arenaId, (tx) => removeManager(tx, asking(c), id));
  return answer(c, "DELETE /:arena/gestor/equipe/:pessoa_id", { ok: true, sem_acesso });
});
