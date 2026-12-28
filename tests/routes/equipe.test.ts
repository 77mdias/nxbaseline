import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INVITE_DAYS, provisionalRefusal, refusals } from "@/contracts/acesso";
import { hyperdrive } from "../db/connection";
import { hashOf, makeAccount, makeArena, makeLink, makePerson as makeRecord, only, owner, somePhone } from "../db/fixtures";
import { type Browser, browser, deliver, env, queued, type Reply } from "./client";
import { codeFor, mailTo } from "./mail";
import { ageSessions, type Arena, enter, makePerson, makeToken, OTHER_PASSWORD, PASSWORD, type Person, setPassword, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

let arena: Arena;
let manager: Person;
let page: Browser;
let student: Person;
beforeEach(async () => {
  queued.length = 0;
  arena = await makeArena();
  [manager, student] = await Promise.all([makePerson(arena, "gestor"), makePerson(arena)]);
  page = await signedIn(manager.email);
});
afterEach(() => void vi.restoreAllMocks());

const params = (more: Record<string, string> = {}) => ({ arena: arena.slug, ...more });
const invite = (id: string, papel = "aluno", from = page) => from.call("POST /:arena/gestor/pessoas/:id/convite", { params: params({ id }), body: { papel } });
const provisional = (id: string, from = page) => from.call("POST /:arena/gestor/pessoas/:id/senha-provisoria", { params: params({ id }) });
const team = (from = page) => from.call("GET /:arena/gestor/equipe", { params: params() });
const promote = (pessoa_id: string, senha = PASSWORD, from = page) => from.call("POST /:arena/gestor/equipe", { params: params(), body: { acao: "promover", pessoa_id, senha } });
const inviteManager = (email: string, more: object = {}, from = page) => from.call("POST /:arena/gestor/equipe", { params: params(), body: { acao: "convidar", nome: "Pessoa Convidada", email, maior_de_18: true, senha: PASSWORD, ...more } });
const remove = (pessoa_id: string, from = page) => from.call("DELETE /:arena/gestor/equipe/:pessoa_id", { params: params({ pessoa_id }) });

const rolesOf = async (pessoa: string) =>
  (await owner<{ papel: string }[]>`select papel from vinculos where pessoa_id = ${pessoa} and situacao = 'ativo' order by papel`).map(({ papel }) => papel);
const trail = async () => (await owner<{ acao: string; quem_id: string }[]>`select acao, quem_id from auditoria where arena_id = ${arena.id} order by quando`).map(({ acao, quem_id }) => [acao, quem_id]);
const tokenIn = (link: unknown) => /\/convite\/([\w-]{43})$/m.exec(String(link))?.[1] ?? "";
const ask = (from: Browser, token: string, body: object) => from.call("POST /:arena/convites/:token/codigo", { params: params({ token }), body });
const accept = (from: Browser, token: string, body: object) => from.call("POST /:arena/convites/:token", { params: params({ token }), body });
const see = async (token = "") => (await browser().call("GET /:arena/convites/:token", { params: params({ token }) })).status;
const someone = () => `n${crypto.randomUUID()}o@exemplo.example`;

describe("the invite a manager sends", () => {
  it("is a link that opens for 7 days, and making another one voids it", async () => {
    const pessoa = await makeRecord(arena, somePhone());
    const { status, body } = await invite(pessoa);
    expect(status).toBe(200);
    expect(body.link).toMatch(new RegExp(`^https://nxbaseline\\.example/${arena.slug}/convite/[\\w-]{43}$`));
    expect(Date.parse(String(body.expira_em)) - Date.now()).toBeCloseTo(INVITE_DAYS * 24 * 3_600_000, -5);
    const open = (link: unknown) => see(tokenIn(link));
    expect(await open(body.link)).toBe(200);
    const second = await invite(pessoa);
    expect([await open(body.link), await open(second.body.link)]).toEqual([410, 200]);
    // Another role has its own.
    await invite(pessoa, "professor");
    expect(await open(second.body.link)).toBe(200);
    expect(JSON.stringify(await owner`select * from convites where pessoa_id = ${pessoa}`)).not.toContain(tokenIn(second.body.link));
    expect(await trail()).toEqual([1, 2, 3].map(() => ["convite_gerado", manager.pessoa]));
  });

  it("is refused for who already has that role, and never for a manager here", async () => {
    expect((await invite(student.pessoa)).body.erro).toEqual(refusals.ja_tem_acesso);
    expect((await invite(student.pessoa, "gestor")).status).toBe(400);
    expect((await invite(student.pessoa, "professor")).status).toBe(200);
  });

  it("works when several are made at the same moment: only one stays open", async () => {
    const pessoa = await makeRecord(arena, somePhone());
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => invite(pessoa)));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    expect(await owner`select from convites where pessoa_id = ${pessoa} and anulado_em is null`).toHaveLength(1);
  });
});

describe("the temporary password a manager makes (TA-22)", () => {
  it("has 12 characters, is shown once and opens only the change of password", async () => {
    const phoneOnly = await makePerson(arena, "aluno", "sem e-mail");
    const { status, body } = await provisional(phoneOnly.pessoa);
    expect({ status, senha: String(body.senha) }).toEqual({ status: 200, senha: expect.stringMatching(/^[a-hjkmnp-z2-9]{12}$/) });
    expect(Date.parse(String(body.expira_em)) - Date.now()).toBeCloseTo(24 * 3_600_000, -5);
    const person = browser();
    expect((await enter(person, phoneOnly.telefone, String(body.senha), arena.slug)).body).toEqual({ passo: "trocar_senha" });
    expect((await person.call("GET /eu")).body.erro).toEqual(refusals.trocar_senha);
    expect(await trail()).toEqual([["senha_provisoria_gerada", manager.pessoa]]);
  });

  it("has one refusal for every reason, with the same work before it (test 3)", async () => {
    const other = await makeArena();
    const elsewhere = await makePerson(other, "aluno", "sem e-mail");
    const twoArenas = await makePerson(arena);
    await makeLink(other, await makeRecord(other), twoArenas.conta, "aluno");
    const left = await makePerson(arena, "aluno", "sem e-mail");
    await owner`update vinculos set situacao = 'inativo' where pessoa_id = ${left.pessoa}`;
    const scrypt = vi.spyOn(crypto, "scrypt");
    const cases = [student.pessoa, twoArenas.pessoa, manager.pessoa, elsewhere.pessoa, left.pessoa, await makeRecord(arena), crypto.randomUUID(), "nada"];
    for (const id of cases) {
      scrypt.mockClear();
      const { status, body } = await provisional(id);
      expect({ status, error: provisionalRefusal.safeParse(body).error }).toEqual({ status: 409, error: undefined });
      expect(scrypt).toHaveBeenCalledOnce();
    }
    expect((await enter(browser(), elsewhere.telefone, PASSWORD, other.slug)).status).toBe(200);
    expect(await trail()).toEqual([]);
  });
});

describe("making someone a manager", () => {
  it("asks for the password of who does it, and tells the person and the other managers", async () => {
    const other = await makePerson(arena, "gestor");
    await owner`update pessoas set nome = 'Quem Promoveu' where id = ${manager.pessoa}`;
    await owner`update pessoas set nome = 'Quem Subiu' where id = ${student.pessoa}`;
    expect((await promote(student.pessoa, "não é a senha")).body.erro).toEqual(refusals.senha_do_gestor);
    expect(await rolesOf(student.pessoa)).toEqual(["aluno"]);
    expect(queued).toEqual([]);

    expect((await promote(student.pessoa)).body).toEqual({ ok: true });
    expect(await rolesOf(student.pessoa)).toEqual(["aluno", "gestor"]);
    expect(await trail()).toEqual([["gestor_promovido", manager.pessoa]]);
    const tasks = await deliver();
    // Ids and nothing else: a message may stay for days among the ones that failed.
    for (const task of tasks) expect(Object.keys(task).toSorted()).toEqual(["arena_id", "id", "para", "tipo"]);
    expect(JSON.stringify(tasks)).not.toMatch(/@|Quem/);
    expect(mailTo(student.email)).toMatchObject([{ subject: "Agora você é gestor da arena", text: expect.stringContaining("Quem Promoveu") }]);
    expect(mailTo(other.email)).toMatchObject([{ subject: "A sua arena tem um novo gestor", text: expect.stringContaining(`Quem Subiu (${student.email})`) }]);
    expect(mailTo(manager.email)).toEqual([]);
    expect((await promote(student.pessoa)).body.erro).toEqual(refusals.ja_tem_acesso);
  });

  it("has the same limit of errors as the sign-in", async () => {
    for (let time = 0; time < 5; time++) await promote(student.pessoa, "errada");
    expect((await promote(student.pessoa)).body.erro).toEqual(refusals.tentativas);
    expect(await rolesOf(student.pessoa)).toEqual(["aluno"]);
  });

  it("is refused without a confirmed e-mail, to a minor, to who has no access, and to who is from another arena (test 3)", async () => {
    const phoneOnly = await makePerson(arena, "aluno", "sem e-mail");
    expect((await promote(phoneOnly.pessoa)).body.erro).toEqual(refusals.gestor_sem_email);
    expect((await promote(await makeRecord(arena))).body.erro).toEqual(refusals.gestor_sem_email);
    const minor = await makePerson(arena);
    await owner`update pessoas set maior_de_idade = false, nascimento = '2012-01-01' where id = ${minor.pessoa}`;
    expect((await promote(minor.pessoa)).body.erro).toEqual(refusals.gestor_menor);
    const elsewhere = await makePerson(await makeArena());
    expect((await promote(elsewhere.pessoa)).status).toBe(404);
    for (const { pessoa } of [phoneOnly, minor, elsewhere]) expect(await rolesOf(pessoa)).toEqual(["aluno"]);
    expect(queued).toEqual([]);
  });

  it("brings back who was one before", async () => {
    await promote(student.pessoa);
    await remove(student.pessoa);
    expect((await promote(student.pessoa)).status).toBe(200);
    expect(await rolesOf(student.pessoa)).toEqual(["aluno", "gestor"]);
  });
});

describe("a manager who left and came back with another account", () => {
  it("manages with the account of today, and the one from before opens nothing", async () => {
    const leaving = await makePerson(arena, "gestor");
    expect((await remove(leaving.pessoa)).status).toBe(200);
    const token = tokenIn((await invite(leaving.pessoa)).body.link);
    const email = someone();
    const now = browser();
    await ask(now, token, { email });
    expect((await accept(now, token, { como: "email", email, codigo: codeFor(email), senha: PASSWORD, termos: true })).status).toBe(200);

    expect((await promote(leaving.pessoa)).status).toBe(200);
    expect(await rolesOf(leaving.pessoa)).toEqual(["aluno", "gestor"]);
    expect((await team(now)).status).toBe(200);
    const before = await signedIn(leaving.email);
    expect((await team(before)).status).toBe(403);
    expect((await before.call("GET /eu/vinculos")).body).toEqual({ vinculos: [] });
  });
});

/** No message, no other invite, and the last link that went out still opens. */
async function expectBlocked({ status, body, headers }: Reply, last: string, sent: number) {
  expect({ status, erro: body.erro }).toEqual({ status: 429, erro: refusals.tentativas });
  expect(Number(headers.get("Retry-After"))).toBeGreaterThan(14 * 60);
  expect(mailTo(last)).toHaveLength(sent);
  expect(await owner`select from convites where arena_id = ${arena.id}`).toHaveLength(5);
  expect(await see(tokenIn(mailTo(last).at(-1)?.text))).toBe(200);
}

describe("inviting a manager from outside", () => {
  it("sends the link to the person, and tells the others only when they accept, with the e-mail that did", async () => {
    const invited = someone();
    expect((await inviteManager(invited)).body).toEqual({ ok: true });
    const [message] = mailTo(invited);
    const token = tokenIn(message?.text);
    expect(token).not.toBe("");
    expect(queued).toEqual([]);
    expect((await team()).body.convites).toMatchObject([{ nome: "Pessoa Convidada", email: invited }]);

    // The link is good for whoever has it, so the notice shows who came in.
    const email = someone();
    const person = browser();
    await person.call("POST /:arena/convites/:token/codigo", { params: params({ token }), body: { email } });
    const body = { como: "email", email, codigo: codeFor(email), senha: PASSWORD, termos: true, maior_de_18: true };
    expect((await person.call("POST /:arena/convites/:token", { params: params({ token }), body })).status).toBe(200);
    await deliver();
    expect(mailTo(manager.email)).toMatchObject([{ text: expect.stringContaining(`(${email})`) }]);
    expect(mailTo(email).at(-1)?.subject).toBe("Agora você é gestor da arena");
    const { body: list } = await team(person);
    expect(list.convites).toEqual([]);
    expect(list.gestores).toEqual(
      expect.arrayContaining([expect.objectContaining({ email: manager.email, voce: false }), expect.objectContaining({ email, voce: true })]),
    );
    expect(await trail()).toMatchObject([["gestor_convidado", manager.pessoa], ["convite_aceito", expect.any(String)]]);
  });

  it("again voids the first link and keeps one record of the person", async () => {
    const invited = someone();
    await inviteManager(invited);
    await inviteManager(invited, { nome: "Nome Corrigido" });
    const [first, second] = mailTo(invited).map(({ text }) => tokenIn(text));
    expect([await see(first), await see(second)]).toEqual([410, 200]);
    expect(await owner`select nome from pessoas where arena_id = ${arena.id} and email_contato = ${invited}`).toEqual([{ nome: "Nome Corrigido" }]);
    expect((await inviteManager(manager.email)).body.erro).toEqual(refusals.ja_tem_acesso);
  });

  it("stops at the sixth message to the same address, whoever sends it", async () => {
    const invited = someone();
    // Neither of the two gets to the limit of an account.
    const other = await signedIn((await makePerson(arena, "gestor")).email);
    for (const from of [page, page, page, other, other]) expect((await inviteManager(invited, {}, from)).status).toBe(200);
    await expectBlocked(await inviteManager(invited, { nome: "Outro Nome" }, other), invited, 5);
    expect(await owner`select nome from pessoas where email_contato = ${invited}`).toEqual([{ nome: "Pessoa Convidada" }]);
  });

  it("stops at the sixth message of the same account, whoever gets it", async () => {
    const invited = Array.from({ length: 5 }, someone);
    for (const email of invited) expect((await inviteManager(email)).status).toBe(200);
    const sixth = someone();
    const blocked = await inviteManager(sixth);
    expect(mailTo(sixth)).toEqual([]);
    await expectBlocked(blocked, invited.at(-1) ?? "", 1);
  });

  it("asks for the password and for the age, and never tells that the e-mail has an account", async () => {
    const invited = someone();
    expect((await inviteManager(invited, { senha: "errada" })).body.erro).toEqual(refusals.senha_do_gestor);
    expect((await inviteManager(invited, { maior_de_18: false })).status).toBe(400);
    expect(mailTo(invited)).toEqual([]);
    const known = await makePerson(await makeArena());
    const [free, taken] = [await inviteManager(invited), await inviteManager(known.email)];
    expect({ status: taken.status, body: taken.body, headers: [...taken.headers] }).toEqual({ status: free.status, body: free.body, headers: [...free.headers] });
  });
});

describe("taking a manager away", () => {
  it("ends their access at the next request, and every open invite to be a manager", async () => {
    const other = await makePerson(arena, "gestor");
    const theirs = await signedIn(other.email);
    const invited = someone();
    await inviteManager(invited);
    const student2 = await makeRecord(arena, somePhone());
    await invite(student2);
    expect((await team(theirs)).status).toBe(200);
    expect((await remove(other.pessoa)).body).toEqual({ ok: true, sem_acesso: [] });
    expect((await team(theirs)).status).toBe(403);
    expect((await team()).body).toMatchObject({ gestores: [{ pessoa_id: manager.pessoa, voce: true }], convites: [] });
    const token = tokenIn(mailTo(invited)[0]?.text);
    expect(await see(token)).toBe(410);
    // The invite of a student has nothing to do with it.
    expect(await owner`select from convites where pessoa_id = ${student2} and anulado_em is null`).toHaveLength(1);
    expect(await trail()).toEqual(expect.arrayContaining([["gestor_removido", manager.pessoa], ["convite_anulado", manager.pessoa]]));
  });

  it("closes every way back that they kept: the invites for themselves, and the ones they made for anyone (A-69)", async () => {
    const leaving = await makePerson(arena, "gestor");
    const theirs = await signedIn(leaving.email);
    const record = await makeRecord(arena, somePhone());
    const own = tokenIn((await invite(leaving.pessoa, "professor", theirs)).body.link);
    const made = tokenIn((await invite(record, "professor", theirs)).body.link);
    const given = tokenIn((await invite(leaving.pessoa, "aluno")).body.link);
    // The codes are already in their hands.
    const email = someone();
    const stranger = browser();
    await ask(theirs, own, {});
    await ask(stranger, made, { email });

    expect((await remove(leaving.pessoa)).status).toBe(200);
    const answers = [
      await ask(theirs, own, {}),
      await accept(theirs, own, { como: "conta", codigo: codeFor(leaving.email), senha: OTHER_PASSWORD }),
      await ask(stranger, made, { email }),
      await accept(stranger, made, { como: "email", email, codigo: codeFor(email), senha: PASSWORD, termos: true }),
    ];
    for (const { status, body } of answers) expect({ status, erro: body.erro }).toEqual({ status: 410, erro: refusals.convite });
    expect([await see(own), await see(made), await see(given)]).toEqual([410, 410, 410]);
    for (const pessoa of [leaving.pessoa, record]) expect(await rolesOf(pessoa)).toEqual([]);
    expect(await owner`select from "user" where email = ${email}`).toHaveLength(0);

    // One line for each, and only ids in it.
    const voided = await owner`select id from convites where arena_id = ${arena.id} and anulado_em is not null order by id`;
    expect(voided).toHaveLength(3);
    expect(await owner`select entidade_id as id from auditoria where acao = 'convite_anulado' and entidade = 'convites' and quem_id = ${manager.pessoa} order by entidade_id`).toEqual(voided);
  });

  it("leaves the invites that another manager made, also the one that took the place of theirs", async () => {
    const leaving = await makePerson(arena, "gestor");
    const theirs = await signedIn(leaving.email);
    const [third, replaced] = [await makeRecord(arena, somePhone()), await makeRecord(arena, somePhone())];
    await invite(replaced, "aluno", theirs);
    const kept = [(await invite(third)).body.link, (await invite(replaced)).body.link].map(tokenIn);
    expect((await remove(leaving.pessoa)).status).toBe(200);
    expect([await see(kept[0]), await see(kept[1])]).toEqual([200, 200]);
  });

  it("is undone as a whole when the trail cannot be written", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const leaving = await makePerson(arena, "gestor");
    const theirs = await signedIn(leaving.email);
    const own = tokenIn((await invite(leaving.pessoa, "professor", theirs)).body.link);
    const before = await trail();
    const broken = { DB_APP: hyperdrive("nx_app", { "teste.falhar": "auditoria:INSERT" }) } as Partial<typeof env>;
    expect((await page.call("DELETE /:arena/gestor/equipe/:pessoa_id", { params: params({ pessoa_id: leaving.pessoa }), env: broken })).status).toBe(500);
    expect(await rolesOf(leaving.pessoa)).toEqual(["gestor"]);
    expect(await see(own)).toBe(200);
    expect(await trail()).toEqual(before);
  });

  it("voids only the invite of who was only invited: link and code stop, and the ones of others go on", async () => {
    const [wrong, right] = [someone(), someone()];
    await inviteManager(wrong);
    await inviteManager(right);
    const [wrongToken, rightToken] = [wrong, right].map((address) => tokenIn(mailTo(address)[0]?.text));
    const stranger = browser();
    await stranger.call("POST /:arena/convites/:token/codigo", { params: params({ token: wrongToken ?? "" }), body: { email: wrong } });
    const invited = only(await owner<{ id: string }[]>`select id from pessoas where email_contato = ${wrong}`).id;

    expect((await remove(invited)).body).toEqual({ ok: true, sem_acesso: [] });
    expect([await see(wrongToken), await see(rightToken)]).toEqual([410, 200]);
    const body = { como: "email", email: wrong, codigo: codeFor(wrong), senha: PASSWORD, termos: true, maior_de_18: true };
    expect((await stranger.call("POST /:arena/convites/:token", { params: params({ token: wrongToken ?? "" }), body })).body.erro).toEqual(refusals.convite);
    expect((await team()).body.convites).toMatchObject([{ email: right }]);
    expect((await trail()).at(-1)).toEqual(["convite_gestor_cancelado", manager.pessoa]);
    expect((await remove(invited)).status).toBe(404);
    expect((await trail()).filter(([acao]) => acao === "convite_gestor_cancelado")).toHaveLength(1);
  });

  it("does not reach the invite of a manager in another arena, nor the one of a student", async () => {
    const other = await makeArena();
    const theirs = await makeRecord(other, somePhone());
    const token = await makeToken(other, theirs, "gestor");
    const pupil = await makeRecord(arena, somePhone());
    await invite(pupil);
    for (const id of [theirs, pupil]) expect((await remove(id)).status).toBe(404);
    expect(await owner`select from convites where token_hash = ${hashOf(token)} and anulado_em is null`).toHaveLength(1);
    expect(await owner`select from convites where pessoa_id = ${pupil} and anulado_em is null`).toHaveLength(1);
  });

  it("never takes oneself, and answers 404 for who is not one", async () => {
    await makePerson(arena, "gestor");
    expect((await remove(manager.pessoa)).body.erro).toEqual(refusals.ultimo_gestor);
    for (const id of [student.pessoa, crypto.randomUUID(), "nada", (await makePerson(await makeArena(), "gestor")).pessoa]) expect((await remove(id)).status).toBe(404);
    expect(await rolesOf(manager.pessoa)).toEqual(["gestor"]);
  });
});

const replaceProvisional = (from: Browser, senha: string) => from.call("POST /senha/nova", { body: { como: "provisoria", senha } });
const confirmEmail = async (from: Browser, senha_atual: string, email: string, senha: string) => {
  await from.call("POST /eu/email/codigo", { body: { senha_atual, email } });
  return from.call("PUT /eu/email", { body: { email, codigo: codeFor(email), senha } });
};

/** Someone else signs in with a temporary password that this manager made. */
const takeOver = async (person: Person, by: Browser) => {
  const from = await signedIn(person.telefone, arena.slug, String((await provisional(person.pessoa, by)).body.senha));
  await replaceProvisional(from, OTHER_PASSWORD);
  return from;
};
const becomeManager = async (from: Browser, { pessoa }: Person, by: Browser) => {
  await confirmEmail(from, OTHER_PASSWORD, someone(), PASSWORD);
  await promote(pessoa, PASSWORD, by);
};
const inviteSomeone = async (by: Browser) => tokenIn((await invite(await makeRecord(arena, somePhone()), "professor", by)).body.link);
const needs = (body: Reply["body"]) => new Map((body.sem_acesso as { pessoa_id: string; precisa: string }[]).map(({ pessoa_id, precisa }) => [pessoa_id, precisa]));

describe("a manager who leaves with a temporary password they made (A-73)", () => {
  let leaving: Person;
  let teacher: Person;
  let theirs: Browser;
  /** What the manager who leaves types: the one they made, and the one they put in its place. */
  let made: string;
  beforeEach(async () => {
    [leaving, teacher] = await Promise.all([makePerson(arena, "gestor"), makePerson(arena, "professor", "sem e-mail")]);
    made = String((await provisional(teacher.pessoa, await signedIn(leaving.email))).body.senha);
    theirs = await signedIn(teacher.telefone, arena.slug, made);
    await replaceProvisional(theirs, OTHER_PASSWORD);
  });

  it("comes in no more as the other person, who asks for another password at the front desk", async () => {
    expect((await theirs.call("GET /eu")).status).toBe(200);
    const elsewhere = await signedIn(teacher.telefone, arena.slug, OTHER_PASSWORD);
    const nome = "Pessoa de Teste";
    expect((await remove(leaving.pessoa)).body).toEqual({ ok: true, sem_acesso: [{ pessoa_id: teacher.pessoa, nome, precisa: "provisoria" }] });

    for (const open of [theirs, elsewhere]) expect((await open.call("GET /eu")).status).toBe(401);
    for (const senha of [made, OTHER_PASSWORD, PASSWORD, " "]) expect((await enter(browser(), teacher.telefone, senha, arena.slug)).body.erro).toEqual(refusals.credencial_na_arena);

    const again = String((await provisional(teacher.pessoa)).body.senha);
    const right = await signedIn(teacher.telefone, arena.slug, again);
    expect((await replaceProvisional(right, PASSWORD)).status).toBe(200);
    expect((await enter(browser(), teacher.telefone, PASSWORD, arena.slug)).status).toBe(200);
    expect(await rolesOf(teacher.pessoa)).toEqual(["professor"]);
  });

  it("loses this arena when they put their own e-mail there, and the account stays as it is in another one", async () => {
    const mine = someone();
    expect((await confirmEmail(theirs, OTHER_PASSWORD, mine, PASSWORD)).status).toBe(200);
    const other = await makeArena();
    await makeLink(other, await makeRecord(other), teacher.conta, "aluno");

    expect((await remove(leaving.pessoa)).body).toMatchObject({ ok: true, sem_acesso: [{ pessoa_id: teacher.pessoa, precisa: "convite" }] });
    expect((await theirs.call("GET /eu/vinculos")).body).toEqual({ vinculos: [{ arena: { slug: other.slug, nome: "Arena de Teste" }, papel: "aluno" }] });
    for (const login of [mine, teacher.telefone]) expect((await enter(browser(), login, PASSWORD, arena.slug)).status).not.toBe(200);
    expect((await enter(browser(), mine, PASSWORD, other.slug)).status).toBe(200);

    // The right person never had that e-mail: they come back with an account of their own.
    const token = tokenIn((await invite(teacher.pessoa, "professor")).body.link);
    const [right, email] = [browser(), someone()];
    await ask(right, token, { email });
    expect((await accept(right, token, { como: "email", email, codigo: codeFor(email), senha: OTHER_PASSWORD, termos: true })).status).toBe(200);
    expect(await rolesOf(teacher.pessoa)).toEqual(["professor"]);
    expect((await enter(browser(), teacher.telefone, OTHER_PASSWORD, arena.slug)).status).toBe(200);
    expect((await enter(browser(), mine, PASSWORD, arena.slug)).body.erro).toEqual(refusals.sem_vinculo);
  });

  it("the right person, who had confirmed the e-mail, comes back with the same account", async () => {
    const email = someone();
    expect((await confirmEmail(theirs, OTHER_PASSWORD, email, PASSWORD)).status).toBe(200);
    expect((await remove(leaving.pessoa)).body.sem_acesso).toMatchObject([{ precisa: "convite" }]);

    const token = tokenIn((await invite(teacher.pessoa, "professor")).body.link);
    const right = await signedIn(email);
    await ask(right, token, {});
    expect((await accept(right, token, { como: "conta", codigo: codeFor(email), senha: OTHER_PASSWORD })).status).toBe(200);
    expect(await rolesOf(teacher.pessoa)).toEqual(["professor"]);
    expect(await owner`select from vinculos where pessoa_id = ${teacher.pessoa} and conta_id = ${teacher.conta} and situacao = 'ativo'`).toHaveLength(1);
  });

  it("never takes away who asks, not even when they fit", async () => {
    const email = someone();
    await confirmEmail(theirs, OTHER_PASSWORD, email, PASSWORD);
    expect((await promote(teacher.pessoa)).status).toBe(200);
    const asking = await signedIn(email);
    expect((await remove(leaving.pessoa, asking)).body).toEqual({ ok: true, sem_acesso: [] });
    expect(await rolesOf(teacher.pessoa)).toEqual(["gestor", "professor"]);
    expect((await team(asking)).status).toBe(200);
  });

  it.each(["account:UPDATE", "session:DELETE", "auditoria:INSERT"])("is still a manager when any of it fails, at %s", async (write) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const kept = tokenIn((await invite(leaving.pessoa, "aluno", await signedIn(leaving.email))).body.link);
    const before = await trail();
    const broken = { DB_APP: hyperdrive("nx_app", { "teste.falhar": write }) } as Partial<typeof env>;
    expect((await page.call("DELETE /:arena/gestor/equipe/:pessoa_id", { params: params({ pessoa_id: leaving.pessoa }), env: broken })).status).toBe(500);
    expect(await rolesOf(leaving.pessoa)).toEqual(["gestor"]);
    expect(await see(kept)).toBe(200);
    expect((await theirs.call("GET /eu")).status).toBe(200);
    expect(await trail()).toEqual(before);
  });

  describe("and who became a manager in the name of the other person", () => {
    let theirInvite: string;
    let pupil: Person;
    let asPupil: Browser;
    beforeEach(async () => {
      await becomeManager(theirs, teacher, await signedIn(leaving.email));
      pupil = await makePerson(arena, "aluno", "sem e-mail");
      theirInvite = await inviteSomeone(theirs);
      asPupil = await takeOver(pupil, theirs);
    });

    it("comes back neither by an invite nor by a temporary password made in that name", async () => {
      expect(await rolesOf(teacher.pessoa)).toEqual(["gestor", "professor"]);
      expect([await see(theirInvite), (await asPupil.call("GET /eu")).status]).toEqual([200, 200]);

      const { body } = await remove(leaving.pessoa);
      expect(body.sem_acesso).toHaveLength(2);
      expect(needs(body)).toEqual(new Map([[teacher.pessoa, "convite"], [pupil.pessoa, "provisoria"]]));
      expect(await rolesOf(teacher.pessoa)).toEqual([]);
      expect(await see(theirInvite)).toBe(410);
      expect((await asPupil.call("GET /eu")).status).toBe(401);
      expect((await enter(browser(), pupil.telefone, OTHER_PASSWORD, arena.slug)).status).toBe(401);
    });

    it("nor by a second person that the first one made a manager", async () => {
      const [second, last] = [await makePerson(arena, "professor", "sem e-mail"), await makePerson(arena, "aluno", "sem e-mail")];
      const asSecond = await takeOver(second, theirs);
      await becomeManager(asSecond, second, theirs);
      const invited = await inviteSomeone(asSecond);
      const asLast = await takeOver(last, asSecond);
      expect(await rolesOf(second.pessoa)).toEqual(["gestor", "professor"]);

      const { body } = await remove(leaving.pessoa);
      expect(body.sem_acesso).toHaveLength(4);
      expect(needs(body)).toEqual(new Map([[teacher.pessoa, "convite"], [second.pessoa, "convite"], [pupil.pessoa, "provisoria"], [last.pessoa, "provisoria"]]));
      expect([await see(theirInvite), await see(invited)]).toEqual([410, 410]);
      for (const open of [asPupil, asLast]) expect((await open.call("GET /eu")).status).toBe(401);
      expect((await team()).body.gestores).toMatchObject([{ pessoa_id: manager.pessoa }]);
    });

    it("while what the other managers made stays good", async () => {
      const other = await makePerson(arena, "gestor");
      const from = await signedIn(other.email);
      const kept = await inviteSomeone(from);
      const untouched = await makePerson(arena, "aluno", "sem e-mail");
      const asUntouched = await takeOver(untouched, from);

      expect([...needs((await remove(leaving.pessoa)).body).keys()].toSorted()).toEqual([teacher.pessoa, pupil.pessoa].toSorted());
      expect(await see(kept)).toBe(200);
      expect((await asUntouched.call("GET /eu")).status).toBe(200);
      expect((await team(from)).status).toBe(200);
    });

    it("and nothing is saved when it fails in what that person made", async () => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const before = await trail();
      // Only the one without an e-mail loses a password, and that comes after the links of the first person.
      const broken = { DB_APP: hyperdrive("nx_app", { "teste.falhar": "account:UPDATE" }) } as Partial<typeof env>;
      expect((await page.call("DELETE /:arena/gestor/equipe/:pessoa_id", { params: params({ pessoa_id: leaving.pessoa }), env: broken })).status).toBe(500);
      expect([await rolesOf(leaving.pessoa), await rolesOf(teacher.pessoa)]).toEqual([["gestor"], ["gestor", "professor"]]);
      expect([await see(theirInvite), (await asPupil.call("GET /eu")).status]).toEqual([200, 200]);
      expect(await trail()).toEqual(before);
    });
  });

  it("changes nothing for them when only an invite is canceled", async () => {
    const invited = someone();
    await inviteManager(invited);
    const { id } = only(await owner<{ id: string }[]>`select id from pessoas where email_contato = ${invited}`);
    expect((await remove(id)).body).toEqual({ ok: true, sem_acesso: [] });
    expect((await theirs.call("GET /eu")).status).toBe(200);
  });
});

describe("whoever left and came back", () => {
  it("signs in with the same account and accepts the new invite", async () => {
    await owner`update vinculos set situacao = 'inativo' where pessoa_id = ${student.pessoa}`;
    expect((await enter(browser(), student.email, PASSWORD, arena.slug)).body.erro).toEqual(refusals.sem_vinculo);
    const { body } = await invite(student.pessoa);
    const token = tokenIn(body.link);
    const person = await signedIn(student.email);
    await person.call("POST /:arena/convites/:token/codigo", { params: params({ token }), body: {} });
    const accepted = await person.call("POST /:arena/convites/:token", { params: params({ token }), body: { como: "conta", codigo: codeFor(student.email), senha: OTHER_PASSWORD } });
    expect(accepted.status).toBe(200);
    expect(await rolesOf(student.pessoa)).toEqual(["aluno"]);
  });
});

describe("a sign-in of 8 days ago", () => {
  it("opens /eu and no route of a manager, also for who has just been promoted", async () => {
    const theirs = await signedIn(student.email);
    await Promise.all([ageSessions(student.conta, 8), ageSessions(manager.conta, 8)]);
    expect((await team()).status).toBe(401);
    expect((await page.call("GET /eu")).status).toBe(200);
    const again = await signedIn(manager.email);
    expect((await promote(student.pessoa, PASSWORD, again)).status).toBe(200);
    expect((await team(theirs)).status).toBe(401);
    expect((await team(await signedIn(student.email))).status).toBe(200);
  });
});

describe("the team", () => {
  it("is only the one of the arena in the path", async () => {
    const conta = await makeAccount("com e-mail");
    await setPassword(conta);
    const other = await makeArena();
    await makeLink(other, await makeRecord(other), conta, "gestor");
    const { email } = only(await owner<{ email: string }[]>`select email from "user" where id = ${conta}`);
    const theirs = await signedIn(email);
    const { body } = await theirs.call("GET /:arena/gestor/equipe", { params: { arena: other.slug } });
    expect(body.gestores).toHaveLength(1);
    expect((await team(theirs)).status).toBe(403);
  });
});
