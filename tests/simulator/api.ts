import { type Context, Hono, type MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import * as contract from "@/contracts/acesso";
import { accessExamples as examples } from "@/contracts/acesso-exemplos";
import type { ErrorBody } from "@/contracts/error";
import { ERROR_STATUS } from "@/contracts/error";
import { checkBody } from "@/contracts/fields";
import { createApi } from "@/server/api/create";
import { saude } from "@/server/api/saude";
import type { ApiEnv } from "@/server/env";

/**
 * Stands in for `src/server/api` so that the screens open in a browser before the real routes exist. Only
 * `tests/simulator/vite.config.ts` puts it in place: `pnpm build` never sees this folder.
 *
 * What is typed picks the answer, and one cookie keeps who is "signed in":
 *   login    aluno@ dois@ dupla@ professor@ gestor@ socio@ responsavel@ semacesso@ antigo@ nexa@ bloqueado@ (any
 *            domain), or the phone (11) 90000-0001, which has a temporary password
 *   senha    anything; `errada` is refused, `repetida-1`, `curta-gestor` and `password1` are refused as a new one
 *   codigo   any six numbers but 000000
 *   convite  aluno, telefone, gestor; anything else is not good any more
 */
const ARENA = { slug: "arena-exemplo", nome: "Arena Exemplo" };
const OTHER = { slug: "quadra-modelo", nome: "Quadra Modelo" };
const one = (papel: contract.ArenaRole, arena = ARENA): contract.Link => ({ arena, papel });

const ACCOUNTS: Record<string, contract.Link[]> = {
  aluno: [one("aluno")],
  dois: [one("aluno"), one("professor", OTHER)],
  dupla: [one("aluno"), one("socio")],
  professor: [one("professor")],
  gestor: [one("gestor")],
  socio: [one("socio")],
  responsavel: [one("responsavel")],
  semacesso: [],
  // Signed in more than 7 days ago: manager routes refuse it, and the rest does not.
  antigo: [one("aluno"), one("gestor")],
  // While the team route does not exist.
  semequipe: [one("gestor")],
};

const refuse = (c: Context, { erro }: ErrorBody) => c.json({ erro }, ERROR_STATUS[erro.codigo]);
const refusal = (name: keyof typeof contract.refusals): ErrorBody => ({ erro: contract.refusals[name] });
const invalid = (campos: Record<string, string>): ErrorBody => ({ erro: { codigo: "validacao", mensagem: "Confira os campos.", campos } });
const NO_SESSION: ErrorBody = { erro: { codigo: "sem_sessao", mensagem: "Entre para continuar." } };

/** Tests say who it is in a header: the simulated DOM drops `Cookie`. */
const who = (c: Context) => c.req.header("X-Simulado") ?? getCookie(c, "simulado") ?? "";
const signIn = (c: Context, account: string) => setCookie(c, "simulado", account, { path: "/", httpOnly: true, sameSite: "Lax" });
const signedIn = (account: string, provisoria_gerada_em: string | null = null) => ({
  passo: "pronto",
  vinculos: ACCOUNTS[account] ?? [],
  provisoria_gerada_em,
});

/** What the server alone finds out about a new password. */
const refusedPassword = (senha: string) =>
  ({ "repetida-1": refusal("senha_repetida"), "curta-gestor": refusal("senha_curta_gestor"), password1: refusal("senha_comum") })[senha];

const routes = new Hono<ApiEnv>();
const slowly: MiddlewareHandler = async (c, next) => {
  if (c.req.method === "POST") await new Promise((resolve) => setTimeout(resolve, 400));
  await next();
};
routes.use(slowly);

routes.post("/entrar", async (c) => {
  const { pedido, campos } = checkBody(contract.signIn, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  const login = contract.readLogin(pedido.login, pedido.arena);
  const account = login?.email?.split("@")[0] ?? "";
  if (account === "bloqueado") return refuse(c, refusal("tentativas"));
  if (login?.telefone === "+5511900000001" && pedido.senha !== "errada") {
    if (pedido.senha === "vencida") return refuse(c, refusal("provisoria_vencida"));
    signIn(c, "provisoria");
    return c.json({ passo: "trocar_senha" });
  }
  if (account === "nexa") return c.json({ passo: "segundo_fator", configurado: true });
  const links = ACCOUNTS[account];
  if (!links || pedido.senha === "errada") return refuse(c, refusal(pedido.arena ? "credencial_na_arena" : "credencial"));
  if (pedido.arena && !links.some(({ arena }) => arena.slug === pedido.arena)) return refuse(c, refusal("sem_vinculo"));
  // Signing in again is what makes an old session new.
  signIn(c, account === "antigo" && who(c) ? "renovado" : account);
  return c.json(signedIn(account));
});

routes.post("/sair", (c) => {
  setCookie(c, "simulado", "", { path: "/", maxAge: 0 });
  return c.json({ ok: true });
});

routes.post("/senha/codigo", async (c) => {
  const { campos } = checkBody(contract.recoveryRequest, await c.req.json());
  return campos ? refuse(c, invalid(campos)) : c.json({ ok: true });
});

routes.post("/senha/nova", async (c) => {
  const { pedido, campos } = checkBody(contract.newPasswordRequest, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  if (pedido.como === "provisoria") {
    if (who(c) !== "provisoria") return refuse(c, NO_SESSION);
    signIn(c, "aluno");
    return c.json(signedIn("aluno", "2027-03-12T14:30:00.000Z"));
  }
  if (pedido.codigo === "000000") return refuse(c, refusal("codigo"));
  const wrong = refusedPassword(pedido.senha);
  if (wrong) return refuse(c, wrong);
  const account = pedido.email.split("@")[0] ?? "";
  signIn(c, account);
  return c.json(signedIn(account));
});

const links = (c: Context) => (who(c) === "renovado" ? ACCOUNTS.antigo : ACCOUNTS[who(c)]);

routes.get("/eu", (c) => {
  if (who(c) === "provisoria") return refuse(c, refusal("trocar_senha"));
  return links(c) ? c.json({ email: `${who(c)}@exemplo.example`, telefones: [] }) : refuse(c, NO_SESSION);
});
routes.get("/eu/vinculos", (c) => {
  if (who(c) === "provisoria") return refuse(c, refusal("trocar_senha"));
  if (who(c) === "falha") return refuse(c, { erro: { codigo: "erro_interno", mensagem: "Algo deu errado. Tente de novo." } });
  return links(c) ? c.json({ vinculos: links(c) }) : refuse(c, NO_SESSION);
});

routes.get("/:arena/publico", (c) => {
  const arena = [ARENA, OTHER].find(({ slug }) => slug === c.req.param("arena"));
  return arena ? c.json({ arena }) : refuse(c, refusal("arena"));
});

routes.get("/:arena/gestor/equipe", (c) => {
  if (who(c) === "semequipe") return refuse(c, { erro: { codigo: "nao_encontrado", mensagem: "Não encontrado." } });
  if (!links(c) || who(c) === "antigo") return refuse(c, NO_SESSION);
  if (!links(c)?.some(({ papel }) => papel === "gestor")) return refuse(c, { erro: { codigo: "sem_permissao", mensagem: "Sem acesso." } });
  return c.json(examples["GET /:arena/gestor/equipe"].respostas.com_convite);
});

const INVITES: Record<string, contract.Link & { telefone: string | null }> = {
  aluno: { ...one("aluno"), telefone: null },
  telefone: { ...one("aluno"), telefone: "(••) •••••-0001" },
  gestor: { ...one("gestor"), telefone: null },
};

routes.get("/:arena/convites/:token", (c) => {
  const invite = INVITES[c.req.param("token")];
  return invite ? c.json(invite) : refuse(c, refusal("convite"));
});

routes.post("/:arena/convites/:token/codigo", async (c) => {
  if (!INVITES[c.req.param("token")]) return refuse(c, refusal("convite"));
  const { pedido, campos } = checkBody(contract.inviteCodeRequest, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  const email = links(c) ? `${who(c)}@exemplo.example` : pedido.email;
  return email ? c.json({ enviado_para: contract.maskEmail(email) }) : refuse(c, invalid({ email: "Confira o e-mail." }));
});

routes.post("/:arena/convites/:token", async (c) => {
  const invite = INVITES[c.req.param("token")];
  if (!invite) return refuse(c, refusal("convite"));
  const { arena, papel } = invite;
  const { pedido, campos } = checkBody(papel === "gestor" ? contract.managerInviteAnswer : contract.inviteAnswer, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  if (pedido.como === "conta" && !links(c)) return refuse(c, NO_SESSION);
  if (pedido.como !== "telefone" && pedido.codigo === "000000") return refuse(c, refusal("codigo"));
  if (pedido.como === "telefone" && pedido.senha === "nao-deu-1") return refuse(c, refusal("convite_por_telefone"));
  const wrong = refusedPassword(pedido.senha);
  if (wrong) return refuse(c, wrong);
  signIn(c, papel);
  return c.json({ vinculo: { arena, papel } });
});

export const api = createApi();
api.route("/api", saude);
api.route("/api/v1", routes);
