import { type Context, Hono, type MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import * as contract from "@/contracts/acesso";
import { accessExamples as examples } from "@/contracts/acesso-exemplos";
import type { ErrorBody } from "@/contracts/error";
import { ERROR_STATUS } from "@/contracts/error";
import { checkBody } from "@/contracts/fields";
import { createApi } from "@/server/api/create";
import type { ApiEnv } from "@/server/env";

/**
 * Stands in for `src/server/api` so that the screens open in a browser before the real routes exist. Only
 * `tests/simulator/vite.config.ts` puts it in place: `pnpm build` never sees this folder.
 *
 * What is typed picks the answer, and one cookie keeps who is "signed in":
 *   login    aluno@ dois@ dupla@ professor@ gestor@ socio@ responsavel@ semacesso@ antigo@ bloqueado@ (any domain), or
 *            the phone (11) 90000-0001, which has a temporary password; at /nexa/entrar, nexa@, or nexanova@ to turn on
 *            the second factor
 *   senha    anything; `errada` is refused, `repetida-1`, `curta-gestor` and `password1` are refused as a new one
 *   codigo   any six numbers but 000000, and 999999 when the ten minutes are over; `errado` as a reserve code
 *   conta    to change its e-mail: ninguem@ has none, and deoutro@ belongs to another
 *   endereco `em-uso` is taken, and an organization that already exists has no room for another arena
 *   convite  aluno, telefone, gestor; anything else is not good any more
 *   equipe   taking away "Gestor Modelo" says who lost the access, and the others do not; `jaentrou@` is not open any more
 *            when it is cancelled. What changes lasts until the server restarts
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
  antiga: [one("gestor")],
  // Manages an arena, and not this one.
  fora: [one("aluno"), one("gestor", OTHER)],
  modelo: [one("aluno", OTHER)],
  // The arena without a CNPJ, or without a contact.
  semcnpj: [one("aluno")],
  sofala: [one("aluno")],
  // One read of theirs fails: the account, the contact of the arena or the team.
  semconta: [one("aluno")],
  semcontato: [one("aluno")],
  semequipe: [one("gestor")],
};

const refuse = (c: Context, { erro }: ErrorBody) => c.json({ erro }, ERROR_STATUS[erro.codigo]);
const refusal = (name: keyof typeof contract.refusals): ErrorBody => ({ erro: contract.refusals[name] });
const invalid = (campos: Record<string, string>): ErrorBody => ({ erro: { codigo: "validacao", mensagem: "Confira os campos.", campos } });
const FAILED: ErrorBody = { erro: { codigo: "erro_interno", mensagem: "Algo deu errado. Tente de novo." } };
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
  if (/^nexa(nova)?$/.test(account) && pedido.senha !== "errada") return c.json({ passo: "segundo_fator", configurado: account === "nexa" });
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
  if (account === "nexa") return pedido.senha.length < 15 ? refuse(c, refusal("senha_curta_nexa")) : c.json({ passo: "segundo_fator", configurado: true });
  signIn(c, account);
  return c.json(signedIn(account));
});

routes.post("/2fa", async (c) => {
  const { pedido, campos } = checkBody(contract.secondFactor, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  if (pedido.acao === "ligar") {
    return pedido.senha === "errada" ? refuse(c, refusal("senha_do_gestor")) : c.json(examples["POST /2fa"].respostas.ligar);
  }
  if (pedido.acao === "confirmar" && pedido.codigo === "999999") return refuse(c, NO_SESSION);
  if (pedido.acao === "confirmar" && pedido.codigo === "000000") return refuse(c, refusal("codigo_do_aplicativo"));
  if (pedido.acao === "usar_reserva" && pedido.codigo_reserva === "errado") return refuse(c, refusal("codigo_reserva"));
  signIn(c, "nexa");
  return c.json(examples["POST /2fa"].respostas.confirmado);
});

const links = (c: Context) => (who(c) === "renovado" ? ACCOUNTS.antigo : ACCOUNTS[who(c)]);

routes.get("/eu", (c) => {
  if (who(c) === "provisoria") return refuse(c, refusal("trocar_senha"));
  if (who(c) === "semconta") return refuse(c, FAILED);
  if (who(c) === "aluno") return c.json(examples["GET /eu"].respostas.com_os_dois);
  if (who(c) === "socio") return c.json(examples["GET /eu"].respostas.so_telefone);
  return links(c) ? c.json({ email: `${who(c)}@exemplo.example`, telefones: [] }) : refuse(c, NO_SESSION);
});

routes.post("/eu/email/codigo", async (c) => {
  if (!links(c)) return refuse(c, NO_SESSION);
  const { pedido, campos } = checkBody(contract.emailCodeRequest, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  if (pedido.senha_atual === "errada") return refuse(c, refusal("senha_atual"));
  if (pedido.email.startsWith(`${who(c)}@`)) return refuse(c, refusal("mesmo_email"));
  if (pedido.email.startsWith("bloqueado@")) return refuse(c, refusal("tentativas"));
  return c.json({ enviado_para: contract.maskEmail(pedido.email) });
});

routes.put("/eu/email", async (c) => {
  if (!links(c)) return refuse(c, NO_SESSION);
  const { pedido, campos } = checkBody(contract.emailChange, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  if (pedido.codigo === "000000") return refuse(c, refusal("codigo"));
  const wrong = refusedPassword(pedido.senha);
  return wrong ? refuse(c, wrong) : c.json({ ok: true });
});

routes.get("/:arena/privacidade", (c) => {
  if (!links(c) || who(c) === "antiga") return refuse(c, NO_SESSION);
  if (who(c) === "semcontato") return refuse(c, FAILED);
  const { com_os_dois, sem_nenhum } = examples["GET /:arena/privacidade"].respostas;
  if (who(c) === "semcnpj") return c.json({ ...com_os_dois, cnpj: null });
  if (who(c) === "sofala") return c.json({ ...com_os_dois, contato_privacidade: null });
  return c.json(c.req.param("arena") === ARENA.slug ? com_os_dois : { ...sem_nenhum, arena: OTHER });
});
routes.get("/eu/vinculos", (c) => {
  if (who(c) === "provisoria") return refuse(c, refusal("trocar_senha"));
  if (who(c) === "falha") return refuse(c, FAILED);
  return links(c) ? c.json({ vinculos: links(c) }) : refuse(c, NO_SESSION);
});

routes.get("/:arena/publico", (c) => {
  const arena = [ARENA, OTHER].find(({ slug }) => slug === c.req.param("arena"));
  return arena ? c.json({ arena }) : refuse(c, refusal("arena"));
});

const team = structuredClone<contract.AccessAnswer<"GET /:arena/gestor/equipe">>(examples["GET /:arena/gestor/equipe"].respostas.com_convite);
const [, model] = team.gestores;

const managerOnly: MiddlewareHandler = async (c, next) => {
  if (!links(c) || who(c) === "antigo" || who(c) === "antiga") return refuse(c, NO_SESSION);
  if (!links(c)?.some(({ papel }) => papel === "gestor")) return refuse(c, { erro: { codigo: "sem_permissao", mensagem: "Sem acesso." } });
  if (who(c) === "semequipe") return refuse(c, FAILED);
  await next();
};

routes.get("/:arena/gestor/equipe", managerOnly, (c) => c.json(team));

routes.post("/:arena/gestor/equipe", managerOnly, async (c) => {
  const { pedido, campos } = checkBody(contract.newManager, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  if (pedido.senha === "errada") return refuse(c, refusal("senha_do_gestor"));
  if (pedido.acao === "promover") return refuse(c, refusal("gestor_sem_email"));
  const { nome, email } = pedido;
  if (team.gestores.some((manager) => manager.email === email)) return refuse(c, refusal("ja_tem_acesso"));
  if (email.startsWith("bloqueado@")) return refuse(c, refusal("tentativas"));
  team.convites.push({ pessoa_id: crypto.randomUUID(), nome, email, expira_em: new Date(Date.now() + 7 * 86_400_000).toISOString() });
  return c.json({ ok: true });
});

routes.delete("/:arena/gestor/equipe/:pessoa_id", managerOnly, (c) => {
  const id = c.req.param("pessoa_id");
  const manager = team.gestores.find(({ pessoa_id }) => pessoa_id === id);
  const invite = team.convites.find(({ pessoa_id }) => pessoa_id === id);
  if (manager?.voce) return refuse(c, refusal("ultimo_gestor"));
  if (invite) team.convites.splice(team.convites.indexOf(invite), 1);
  if (invite?.email.startsWith("jaentrou@") || (!invite && !manager)) return refuse(c, { erro: { codigo: "nao_encontrado", mensagem: "Não achamos esta pessoa." } });
  if (!manager) return c.json({ ok: true });
  team.gestores.splice(team.gestores.indexOf(manager), 1);
  team.convites.length = 0;
  // What the contract will have later (A-73).
  const sem_acesso = [
    { pessoa_id: crypto.randomUUID(), nome: "Ana Exemplo", precisa: "provisoria" },
    { pessoa_id: crypto.randomUUID(), nome: "Beto Exemplo", precisa: "provisoria" },
    { pessoa_id: crypto.randomUUID(), nome: "Caio Exemplo", precisa: "convite" },
  ];
  return c.json(id === model?.pessoa_id ? { ok: true, sem_acesso } : { ok: true });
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

// ---- The panel of Nexa. `nexavazia` has no arena, and `foradaqui` is whoever opens it at the address of the app. ----

type NexaArena = contract.AccessAnswer<"GET /nexa/arenas">["arenas"][number];
const arenas: NexaArena[] = [...examples["GET /nexa/arenas"].respostas.duas.arenas];
const incomplete = arenas[1] as NexaArena;

const nexaOnly: MiddlewareHandler = async (c, next) => {
  if (who(c) === "foradaqui") return refuse(c, { erro: { codigo: "nao_encontrado", mensagem: "Não encontrado." } });
  if (who(c) === "falha") return refuse(c, FAILED);
  return who(c).startsWith("nexa") ? next() : refuse(c, NO_SESSION);
};

routes.get("/nexa/arenas", nexaOnly, (c) => c.json({ arenas: who(c) === "nexavazia" ? [] : arenas }));

routes.post("/nexa/arenas", nexaOnly, async (c) => {
  const { pedido, campos } = checkBody(contract.newArena, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  if (pedido.slug === "em-uso") return refuse(c, refusal("slug_em_uso"));
  if (pedido.organizacao.tipo === "existente") return refuse(c, refusal("limite_unidades"));
  const { nome, slug, organizacao, cnpj = null, endereco = null, contato_privacidade = null } = pedido;
  const arena: NexaArena = { ...incomplete, nome, slug, cnpj, endereco, contato_privacidade };
  return c.json({ arena: { ...arena, organizacao: { ...arena.organizacao, nome: organizacao.nome, plano: organizacao.plano } } });
});

routes.patch("/nexa/arenas/:id", nexaOnly, async (c) => {
  const { pedido, campos } = checkBody(contract.arenaCorrection, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  const arena = arenas.find(({ id }) => id === c.req.param("id"));
  if (!arena) return refuse(c, { erro: { codigo: "nao_encontrado", mensagem: "Não achamos esta arena." } });
  const { gestor, ...data } = pedido;
  return gestor && arena.teve_gestor ? refuse(c, refusal("ja_teve_gestor")) : c.json({ arena: { ...arena, ...data } });
});

routes.post("/nexa/contas/trocar-email", nexaOnly, async (c) => {
  const { pedido, campos } = checkBody(contract.lostEmailChange, await c.req.json());
  if (campos) return refuse(c, invalid(campos));
  if (pedido.email_novo === pedido.email_atual) return refuse(c, invalid({ email_novo: "Use um e-mail diferente do atual." }));
  if (pedido.codigo === "000000") return refuse(c, refusal("codigo_do_aplicativo"));
  if (pedido.email_atual.startsWith("ninguem@")) return refuse(c, { erro: { codigo: "nao_encontrado", mensagem: "Não achamos conta com este e-mail." } });
  return pedido.email_novo.startsWith("deoutro@") ? refuse(c, refusal("email_de_outra_conta")) : c.json({ ok: true });
});

export const api = createApi();
api.route("/api/v1", routes);
