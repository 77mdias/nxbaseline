import { type Context, Hono } from "hono";
import { type AccessAnswer, arenaCorrection, lostEmailChange, newArena } from "@/contracts/acesso";
import { sendEmailTo } from "../email";
import type { ApiEnv } from "../env";
import { inviteLink } from "../services/acesso/convite";
import { emailChanged, managerInvite } from "../services/acesso/mensagens";
import { changeLostEmail, correctArena, listArenas, registerArena } from "../services/nexa";
import { requireRole } from "./access";
import { readBody, smallBody } from "./body";
import { addressOf, answer, idOrNobody, later, onAccounts } from "./request";

/** The panel of Nexa: only at its own address (`refuseOtherAddress`), and only after the second factor. */
export const nexa = new Hono<ApiEnv>();

const asking = (c: Context<ApiEnv>) => ({ contaId: c.var.sessao.contaId, ip: addressOf(c) });

/** Here and not through the queue, which would keep the link and the address. */
function sendInvite(c: Context<ApiEnv>, { nome, slug }: AccessAnswer<"POST /nexa/arenas">["arena"], token: string, to: string): void {
  later(c, "convite_primeiro_gestor", sendEmailTo(c.env, { to, ...managerInvite(nome, inviteLink(c.env, slug, token)) }));
}

nexa.get("/nexa/arenas", requireRole("nexa"), async (c) => answer(c, "GET /nexa/arenas", { arenas: await onAccounts(c, listArenas) }));

nexa.post("/nexa/arenas", requireRole("nexa"), smallBody, async (c) => {
  const pedido = await readBody(c, newArena);
  const { arena, token } = await onAccounts(c, (db) => registerArena(db, c.env, asking(c), pedido));
  sendInvite(c, arena, token, pedido.gestor.email);
  return answer(c, "POST /nexa/arenas", { arena });
});

nexa.patch("/nexa/arenas/:id", requireRole("nexa"), smallBody, async (c) => {
  const pedido = await readBody(c, arenaCorrection);
  const { arena, token } = await onAccounts(c, (db) => correctArena(db, c.env, asking(c), idOrNobody(c.req.param("id")), pedido));
  if (token && pedido.gestor) sendInvite(c, arena, token, pedido.gestor.email);
  return answer(c, "PATCH /nexa/arenas/:id", { arena });
});

nexa.post("/nexa/contas/trocar-email", requireRole("nexa"), smallBody, async (c) => {
  const pedido = await readBody(c, lostEmailChange);
  await onAccounts(c, (db) => changeLostEmail(db, c.env, asking(c), pedido));
  later(c, "aviso_email_trocado", sendEmailTo(c.env, { to: pedido.email_atual, ...emailChanged() }));
  return answer(c, "POST /nexa/contas/trocar-email", { ok: true });
});
