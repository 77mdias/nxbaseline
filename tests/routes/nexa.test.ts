import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AccessRoute, INVITE_DAYS, refusals } from "@/contracts/acesso";
import { RESERVED_NAMES } from "@/contracts/reserved-names";
import { api } from "@/server/api";
import { listRoutes } from "@/server/api/access";
import { hyperdrive } from "../db/connection";
import { hashOf, makeArena, only, owner } from "../db/fixtures";
import { type Browser, browser, env, HOST, nexaBrowser, type Reply } from "./client";
import { codeFor, mail, mailTo } from "./mail";
import { copyOf, enter, freshCode, makeNexa, makePerson, nexaSignedIn, PASSWORD, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

let nexa: Awaited<ReturnType<typeof makeNexa>>;
let panel: Browser;
let uri: string;
beforeEach(async () => {
  nexa = await makeNexa();
  ({ page: panel, uri } = await nexaSignedIn(nexa));
});
afterEach(() => void vi.restoreAllMocks());

const someone = () => `n${randomUUID()}o@exemplo.example`;
const someSlug = () => `arena-${randomUUID().slice(0, 8)}`;
const form = (more: object = {}) => ({
  organizacao: { tipo: "nova", nome: "Organização Exemplo", plano: "pro" },
  nome: "Arena Exemplo",
  slug: someSlug(),
  gestor: { nome: "Pessoa Convidada", email: someone() },
  ...more,
});
const register = (body: object, more: Partial<typeof env> = {}) => panel.call("POST /nexa/arenas", { body, env: more });
const correct = (id: string, body: object) => panel.call("PATCH /nexa/arenas/:id", { params: { id }, body });
const list = async (from = panel) => (await from.call("GET /nexa/arenas")).body.arenas as { id: string; slug: string; teve_gestor: boolean }[];

type Made = { id: string; slug: string; organizacao: { id: string } };
const arenaIn = ({ status, body }: Reply): Made => {
  expect(status).toBe(200);
  return body.arena as Made;
};
/** The link in the last message to that address. */
const linkFor = (email: string) => /^https:\S+$/m.exec(mailTo(email).at(-1)?.text ?? "")?.[0] ?? "";
const tokenFor = (email: string) => linkFor(email).split("/").at(-1) ?? "";
const see = async (slug: string, token: string) => (await browser().call("GET /:arena/convites/:token", { params: { arena: slug, token } })).status;

/** Accepts the invite of a manager with a new account, and stays signed in. */
async function acceptAs(slug: string, token: string, email = someone()): Promise<Browser> {
  const page = browser();
  const params = { arena: slug, token };
  await page.call("POST /:arena/convites/:token/codigo", { params, body: { email } });
  const body = { como: "email", email, codigo: codeFor(email), senha: PASSWORD, termos: true, maior_de_18: true };
  expect((await page.call("POST /:arena/convites/:token", { params, body })).status).toBe(200);
  return page;
}

/** Everything that a new arena saves. */
const saved = async (slug: string, organization: string) =>
  only(await owner`
    select (select count(*)::int from organizacoes where nome = ${organization}) as organizacoes, (select count(*)::int from arenas where slug = ${slug}) as arenas`);

describe("who reaches the panel", () => {
  /** The real list, so that a new route is already in the test. */
  const ofPanel = listRoutes(api)
    .filter(({ path }) => path.startsWith("/api/v1/nexa/"))
    .map(({ method, path }) => `${method} ${path.replace("/api/v1", "")}` as AccessRoute);

  it("has these routes", () => expect(ofPanel.toSorted()).toEqual(["GET /nexa/arenas", "PATCH /nexa/arenas/:id", "POST /nexa/arenas", "POST /nexa/contas/trocar-email"]));

  it.each(ofPanel)("%s: nobody without the second factor, and nobody of an arena", async (route) => {
    const arena = await makeArena();
    const passwordOnly = nexaBrowser();
    await enter(passwordOnly, (await makeNexa()).email, PASSWORD);
    const other = await makeNexa();
    const { page: turnedOff } = await nexaSignedIn(other);
    await owner`update "user" set "twoFactorEnabled" = false where id = ${other.conta}`;
    const [manager, student] = [await makePerson(arena, "gestor"), await makePerson(arena)];
    const ofArena = [copyOf(await signedIn(manager.email), nexaBrowser()), copyOf(await signedIn(student.email), nexaBrowser())];

    const body = { ...form(), email_atual: student.email, email_novo: someone(), motivo: "perdeu_acesso" };
    for (const page of [nexaBrowser(), passwordOnly, turnedOff, ...ofArena]) {
      const { status, body: reply } = await page.call(route, { params: { id: arena.id }, ...(route.startsWith("GET") ? {} : { body }) });
      expect({ status, codigo: reply.erro?.codigo }).toEqual({ status: 401, codigo: "sem_sessao" });
    }
    expect(await owner`select from arenas where slug = ${body.slug}`).toHaveLength(0);
    expect(await owner`select from "user" where email = ${student.email}`).toHaveLength(1);
  });
});

describe("registering an arena", () => {
  it("makes it with its organization, and sends the invite of the first manager with the address of the app", async () => {
    const body = form({ cnpj: "11.222.333/0001-81", endereco: "Rua Exemplo, 1", contato_privacidade: "privacidade@exemplo.example" });
    const made = arenaIn(await register(body));
    expect(made).toMatchObject({
      organizacao: { nome: "Organização Exemplo", plano: "pro" },
      nome: "Arena Exemplo",
      slug: body.slug,
      cnpj: "11222333000181",
      endereco: "Rua Exemplo, 1",
      contato_privacidade: "privacidade@exemplo.example",
      situacao: "ativa",
      teve_gestor: false,
    });
    const [message] = mailTo(body.gestor.email);
    expect(message).toMatchObject({ subject: "Convite para ser gestor de uma arena", text: expect.stringContaining("Arena Exemplo") });
    expect(linkFor(body.gestor.email)).toMatch(new RegExp(`^${HOST}/${body.slug}/convite/[\\w-]{43}$`));
    const token = tokenFor(body.gestor.email);
    const invite = only(await owner`select * from convites where arena_id = ${made.id}`);
    expect(invite.token_hash).toBe(hashOf(token));
    expect(JSON.stringify(invite)).not.toContain(token);
    expect((invite.expira_em as Date).getTime() - (invite.criado_em as Date).getTime()).toBe(INVITE_DAYS * 24 * 3_600_000);

    // It opens by the route of the app, and whoever accepts manages the arena.
    expect(await see(body.slug, token)).toBe(200);
    const page = await acceptAs(body.slug, token);
    expect((await page.call("GET /:arena/gestor/equipe", { params: { arena: body.slug } })).status).toBe(200);
    expect((await list()).find(({ id }) => id === made.id)).toMatchObject({ teve_gestor: true });
  });

  it("leaves for later what the authorizations need, and puts the newest first in the list", async () => {
    const first = arenaIn(await register(form()));
    const second = arenaIn(await register(form()));
    expect(first).toMatchObject({ cnpj: null, endereco: null, contato_privacidade: null });
    const ids = (await list()).map(({ id }) => id);
    expect(ids.indexOf(second.id)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(second.id)).toBeLessThan(ids.indexOf(first.id));
  });

  it("refuses an address in use, a reserved one, an organization that does not exist and a wrong field", async () => {
    const taken = await makeArena();
    expect((await register(form({ slug: taken.slug }))).body.erro).toEqual(refusals.slug_em_uso);
    for (const slug of ["entrar", "nexa", "api"]) {
      expect(RESERVED_NAMES.has(slug)).toBe(true);
      expect((await register(form({ slug }))).body.erro?.campos).toEqual({ slug: "Este endereço é reservado. Escolha outro." });
    }
    expect((await register(form({ organizacao: { tipo: "existente", id: randomUUID() } }))).body.erro).toEqual({ codigo: "nao_encontrado", mensagem: "Não achamos esta organização." });
    expect(Object.keys((await register(form({ gestor: { nome: "Pessoa", email: "nada" } }))).body.erro?.campos ?? {})).toEqual(["gestor.email"]);
    expect(await owner`select from arenas where slug in ('entrar', 'nexa', 'api')`).toHaveLength(0);
  });

  it("fits as many units as the plan has", async () => {
    const { organizacao } = arenaIn(await register(form()));
    expect((await register(form({ organizacao: { tipo: "existente", id: organizacao.id } }))).body.erro).toEqual(refusals.limite_unidades);
    const premium = arenaIn(await register(form({ organizacao: { tipo: "nova", nome: "Com Três", plano: "premium" } })));
    expect(arenaIn(await register(form({ organizacao: { tipo: "existente", id: premium.organizacao.id } }))).organizacao).toEqual(premium.organizacao);
  });

  it("lets only one of two at the same moment take an address, or the last unit of a plan", async () => {
    const slug = someSlug();
    const organizations = [`Uma ${randomUUID()}`, `Outra ${randomUUID()}`];
    const same = await Promise.all(organizations.map((nome) => register(form({ slug, organizacao: { tipo: "nova", nome, plano: "pro" } }))));
    expect(same.map(({ status }) => status).toSorted()).toEqual([200, 400]);
    expect(same.find(({ status }) => status === 400)?.body.erro).toEqual(refusals.slug_em_uso);
    // The organization of the one that was refused went away with it.
    expect(await owner`select from organizacoes where nome in ${owner(organizations)}`).toHaveLength(1);

    const { organizacao } = arenaIn(await register(form({ organizacao: { tipo: "nova", nome: "Com Três", plano: "premium" } })));
    await owner`insert into arenas ${owner({ organizacao_id: organizacao.id, nome: "Segunda", slug: someSlug() })}`;
    const last = await Promise.all([1, 2].map(() => register(form({ organizacao: { tipo: "existente", id: organizacao.id } }))));
    expect(last.map(({ status }) => status).toSorted()).toEqual([200, 409]);
    expect(last.find(({ status }) => status === 409)?.body.erro).toEqual(refusals.limite_unidades);
    expect(await owner`select from arenas where organizacao_id = ${organizacao.id}`).toHaveLength(3);
  });

  it.each(["convites:INSERT", "auditoria:INSERT", "registros_nexa:INSERT"])("is undone as a whole when the invite fails, at %s, with nothing about it in the log", async (write) => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    const organization = `Organização ${randomUUID()}`;
    const body = form({ organizacao: { tipo: "nova", nome: organization, plano: "pro" } });
    const { status } = await register(body, { DB_AUTH: hyperdrive("nx_auth", { "teste.falhar": write }) } as Partial<typeof env>);
    expect(status).toBe(500);
    expect(await saved(body.slug, organization)).toEqual({ organizacoes: 0, arenas: 0 });
    expect(mailTo(body.gestor.email)).toEqual([]);
    expect(lines).toHaveBeenCalled();
    for (const secret of [body.slug, organization, body.gestor.email, body.gestor.nome]) expect(JSON.stringify(lines.mock.calls)).not.toContain(secret);

    expect((await register(body)).status).toBe(200);
    expect(await saved(body.slug, organization)).toEqual({ organizacoes: 1, arenas: 1 });
  });

  it("stops at the sixth message to an address or from an account, with nothing saved; what was refused does not count", async () => {
    const taken = await makeArena();
    for (let time = 0; time < 6; time++) expect((await register(form({ slug: taken.slug }))).body.erro).toEqual(refusals.slug_em_uso);
    const email = someone();
    const { id, slug } = arenaIn(await register(form({ gestor: { nome: "Pessoa", email } })));
    for (let time = 0; time < 4; time++) expect((await correct(id, { gestor: { nome: "Pessoa", email } })).status).toBe(200);
    const sent = mail.mock.calls.length;

    const organization = `Organização ${randomUUID()}`;
    const body = form({ organizacao: { tipo: "nova", nome: organization, plano: "pro" } });
    const blocked = [await register(body), await correct(id, { endereco: "Rua Nova, 2", gestor: { nome: "Pessoa", email } })];
    // Neither does another account of Nexa go past the limit of the address.
    ({ page: panel } = await nexaSignedIn(await makeNexa()));
    blocked.push(await correct(id, { gestor: { nome: "Pessoa", email } }));
    for (const { status, body: reply, headers } of blocked) {
      expect({ status, erro: reply.erro }).toEqual({ status: 429, erro: refusals.tentativas });
      expect(Number(headers.get("Retry-After"))).toBeGreaterThan(14 * 60);
    }
    expect(mail.mock.calls.length - sent).toBe(1); // the notice of the second factor of the other account
    expect(await saved(body.slug, organization)).toEqual({ organizacoes: 0, arenas: 0 });
    // The last link that went out is still good, and the correction that came with the refused one was not saved.
    expect(await see(slug, tokenFor(email))).toBe(200);
    expect(only(await owner`select endereco from arenas where id = ${id}`)).toEqual({ endereco: null });
  });
});

describe("correcting an arena", () => {
  it("changes only what came, and sends nothing when there is no manager in it", async () => {
    const body = form({ endereco: "Rua Exemplo, 1" });
    const { id } = arenaIn(await register(body));
    expect(arenaIn(await correct(id, { cnpj: "11222333000181" }))).toMatchObject({ cnpj: "11222333000181", endereco: "Rua Exemplo, 1", contato_privacidade: null });
    expect(arenaIn(await correct(id, { contato_privacidade: "(11) 90000-0000" }))).toMatchObject({ cnpj: "11222333000181", endereco: "Rua Exemplo, 1", contato_privacidade: "(11) 90000-0000" });
    // Neither the name nor the address in the app changes here.
    expect(arenaIn(await correct(id, { nome: "Outra", slug: "outra-arena" }))).toMatchObject({ nome: "Arena Exemplo", slug: body.slug });
    expect(mailTo(body.gestor.email)).toHaveLength(1);
    expect(await see(body.slug, tokenFor(body.gestor.email))).toBe(200);
  });

  it("answers 404 for one that does not exist", async () => {
    for (const id of [randomUUID(), "nada"]) {
      expect((await correct(id, { endereco: "Rua", gestor: { nome: "Pessoa", email: someone() } })).body.erro).toEqual({ codigo: "nao_encontrado", mensagem: "Não achamos esta arena." });
    }
  });

  it("invites again, with any e-mail, and voids the link from before", async () => {
    const body = form();
    const { id } = arenaIn(await register(body));
    const first = tokenFor(body.gestor.email);
    const email = someone();
    expect((await correct(id, { gestor: { nome: "Nome Corrigido", email } })).status).toBe(200);
    expect([await see(body.slug, first), await see(body.slug, tokenFor(email))]).toEqual([410, 200]);
    expect(await owner`select nome, email_contato from pessoas where arena_id = ${id}`).toEqual([{ nome: "Nome Corrigido", email_contato: email }]);
  });

  it("never invites again after someone accepted, even when that manager left", async () => {
    const body = form();
    const { id } = arenaIn(await register(body));
    await acceptAs(body.slug, tokenFor(body.gestor.email));
    const again = { endereco: "Rua Nova, 2", gestor: { nome: "Outra Pessoa", email: someone() } };
    for (const leave of [false, true]) {
      if (leave) await owner`update vinculos set situacao = 'inativo' where arena_id = ${id}`;
      expect((await correct(id, again)).body.erro).toEqual(refusals.ja_teve_gestor);
      expect(await list()).toEqual(expect.arrayContaining([expect.objectContaining({ id, teve_gestor: true, endereco: null })]));
    }
    expect(mailTo(again.gestor.email)).toEqual([]);
    expect(await owner`select from pessoas where arena_id = ${id}`).toHaveLength(1);
    // The data of the arena can still be corrected.
    expect(arenaIn(await correct(id, { endereco: "Rua Nova, 2" }))).toMatchObject({ endereco: "Rua Nova, 2" });
  });
});

describe("which account of Nexa did it (A-77)", () => {
  it("is on record for each of the four actions, and nobody sees it in an answer", async () => {
    const other = await makeNexa();
    const { page: second, uri: secondUri } = await nexaSignedIn(other);
    const body = form();
    const { id } = arenaIn(await register(body));
    const answers = [await second.call("PATCH /nexa/arenas/:id", { params: { id }, body: { endereco: "Rua Nova, 2", gestor: { nome: "Outra Pessoa", email: someone() } } })];
    const person = await makePerson(await makeArena());
    const change = { email_atual: person.email, email_novo: someone(), motivo: "perdeu_acesso", codigo: await freshCode(other, secondUri) };
    answers.push(await second.call("POST /nexa/contas/trocar-email", { body: change }), await panel.call("GET /nexa/arenas"));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);

    const [first, last] = await owner<{ id: string }[]>`select id from convites where arena_id = ${id} order by criado_em`;
    const lines = await owner`select conta_id, acao, alvo_id from registros_nexa where conta_id in (${nexa.conta}, ${other.conta}) order by quando, acao`;
    expect(lines).toEqual([
      { conta_id: nexa.conta, acao: "arena_cadastrada", alvo_id: id },
      { conta_id: nexa.conta, acao: "primeiro_gestor_convidado", alvo_id: first?.id },
      { conta_id: other.conta, acao: "arena_corrigida", alvo_id: id },
      { conta_id: other.conta, acao: "primeiro_gestor_convidado", alvo_id: last?.id },
      // Of who asked, never of the person.
      { conta_id: other.conta, acao: "email_trocado", alvo_id: person.conta },
    ]);
    for (const account of [nexa.conta, other.conta]) expect(JSON.stringify(answers)).not.toContain(account);
  });
});

describe("the people of an arena", () => {
  it("never show in any answer of the panel", async () => {
    const arena = await makeArena();
    const [manager, student] = [await makePerson(arena, "gestor"), await makePerson(arena)];
    const invited = form();
    const replies = [
      await panel.call("GET /nexa/arenas"),
      await register(invited),
      await correct(arena.id, { endereco: "Rua Exemplo, 1" }),
      await correct(arena.id, { gestor: { nome: "Outra", email: someone() } }),
      await panel.call("POST /nexa/contas/trocar-email", { body: { email_atual: manager.email, email_novo: student.email, motivo: "perdeu_acesso", codigo: await freshCode(nexa, uri) } }),
      await panel.call("POST /nexa/contas/trocar-email", { body: { email_atual: student.email, email_novo: someone(), motivo: "perdeu_acesso", codigo: await freshCode(nexa, uri) } }),
    ];
    expect(replies.map(({ status }) => status)).toEqual([200, 200, 200, 409, 409, 200]);
    const written = JSON.stringify(replies.map(({ body }) => body));
    expect(written).toContain(arena.slug);
    const secrets = [manager, student].flatMap(({ conta, pessoa, email, telefone }) => [conta, pessoa, email, telefone.slice(3)]);
    for (const secret of [...secrets, "Pessoa de Teste", invited.gestor.email, invited.gestor.nome]) expect(written).not.toContain(secret);
    // The last one says nothing about where the person has access.
    expect(replies.at(-1)?.body).toEqual({ ok: true });
  });
});
