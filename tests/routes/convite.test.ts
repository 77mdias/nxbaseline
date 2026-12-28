import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { maskEmail, refusals } from "@/contracts/acesso";
import { createCode } from "@/server/auth/codes";
import { keyedHash } from "@/server/auth/hash";
import { TERMS_VERSION } from "@/server/services/acesso/termos";
import { asAuth } from "../db/connection";
import { hashOf, makeAccount, makeArena, makeLink, makePerson as makeRecord, owner, somePhone } from "../db/fixtures";
import { type Browser, browser, env } from "./client";
import { codeFor, mailTo, otherThan } from "./mail";
import { type Arena, emailOf, enter, makeNexa, makePerson, makeToken, OTHER_PASSWORD, PASSWORD, sessionsOf, setPassword, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

let arena: Arena;
let telefone: string;
let pessoa: string;
let token: string;
let email: string;
beforeEach(async () => {
  arena = await makeArena();
  telefone = somePhone();
  pessoa = await makeRecord(arena, telefone);
  token = await makeToken(arena, pessoa);
  email = `n${randomUUID()}o@exemplo.example`;
});
afterEach(() => void vi.restoreAllMocks());

const at = (invite = token, where = arena) => ({ arena: where.slug, token: invite });
const look = (invite?: string, where?: Arena) => browser().call("GET /:arena/convites/:token", { params: at(invite, where) });
const ask = (body: object, page = browser(), params = at()) => page.call("POST /:arena/convites/:token/codigo", { params, body });
const accept = (body: object, page = browser(), params = at()) => page.call("POST /:arena/convites/:token", { params, body });
const newAccount = (codigo: string, more: object = {}) => ({ como: "email", email, codigo, senha: PASSWORD, termos: true, ...more });
const withAccount = (codigo: string, more: object = {}) => ({ como: "conta", codigo, senha: OTHER_PASSWORD, ...more });
const byPhone = { como: "telefone", senha: PASSWORD, termos: true };

/** The row of the code for that e-mail. Other files of tests have theirs in the same table. */
const identifier = () => keyedHash(env, ["aceitar_convite", hashOf(token), email]);
const links = (id = pessoa) => owner`select conta_id, papel, situacao from vinculos where pessoa_id = ${id}`;
const accountsWith = (address: string) => owner`select from "user" where email = ${address}`;

describe("seeing an invite", () => {
  it("shows the arena, the role and the masked phone", async () => {
    expect((await look()).body).toEqual({ arena: { slug: arena.slug, nome: "Arena de Teste" }, papel: "aluno", telefone: `(••) •••••-${telefone.slice(-4)}` });
  });

  it("answers the same for one that is used, voided, expired, of another arena or made up, in every route", async () => {
    const other = await makeArena();
    const [used, voided] = await Promise.all([1, 2].map(async () => makeToken(arena, await makeRecord(arena, somePhone()))));
    // Born like that, because the term of an invite never changes.
    const term = { criado_em: new Date(Date.now() - 7 * 24 * 3_600_000), expira_em: new Date(Date.now() - 1000) };
    const expired = await makeToken(arena, await makeRecord(arena, somePhone()), "aluno", term);
    await owner`update convites set aceito_em = now() where token_hash = ${hashOf(used ?? "")}`;
    await owner`update convites set anulado_em = now() where token_hash = ${hashOf(voided ?? "")}`;
    const cases = [at(used), at(voided), at(expired), at("inventado"), at(token, other), { arena: "nao-existe", token }];
    for (const params of cases) {
      for (const reply of [await browser().call("GET /:arena/convites/:token", { params }), await ask({ email }, browser(), params), await accept(byPhone, browser(), params)]) {
        expect(reply).toMatchObject({ status: 410, body: { erro: refusals.convite } });
      }
    }
    expect(mailTo(email)).toEqual([]);
  });
});

describe("a new account with e-mail", () => {
  it("opens only after the code, comes in, and keeps the terms that were accepted", async () => {
    expect((await ask({ email })).body).toEqual({ enviado_para: maskEmail(email) });
    expect(await accountsWith(email)).toHaveLength(0);
    const page = browser();
    const { status, body } = await accept(newAccount(codeFor(email)), page);
    expect({ status, body }).toEqual({ status: 200, body: { vinculo: { arena: { slug: arena.slug, nome: "Arena de Teste" }, papel: "aluno" } } });
    expect((await page.call("GET /eu")).body).toMatchObject({ email, telefones: [{ telefone: `(••) •••••-${telefone.slice(-4)}` }] });
    expect(await owner`select documento, versao, canal from aceites where quem_id = ${pessoa}`).toEqual([{ documento: "termos_de_uso", versao: TERMS_VERSION, canal: "entregue_pelo_gestor" }]);
    expect((await enter(browser(), email, PASSWORD, arena.slug)).status).toBe(200);
    expect((await look()).status).toBe(410);
  });

  it("asks for the terms, and for the e-mail when nobody is signed in", async () => {
    const { termos: _terms, ...without } = newAccount("000000");
    expect(Object.keys((await accept(without)).body.erro?.campos ?? {})).toEqual(["termos"]);
    expect(Object.keys((await ask({})).body.erro?.campos ?? {})).toEqual(["email"]);
    // Test 8, in the third place where an address can be typed.
    expect((await ask({ email: `${randomUUID()}@sem-email.invalid` })).status).toBe(400);
  });

  it("binds the code to the invite and to the e-mail (A-55)", async () => {
    const other = await makeRecord(arena, somePhone());
    const otherInvite = await makeToken(arena, other);
    await ask({ email });
    const code = codeFor(email);
    expect((await accept(newAccount(code), browser(), at(otherInvite))).body.erro).toEqual(refusals.codigo);
    expect((await accept(newAccount(code, { email: `x${email}` }))).body.erro).toEqual(refusals.codigo);
    const [row] = await owner`select identifier, value, conta_id from verification where identifier = ${identifier()}`;
    expect(row).toMatchObject({ conta_id: null });
    for (const secret of [email, code, token]) expect(JSON.stringify(row)).not.toContain(secret);
    expect((await accept(newAccount(code))).status).toBe(200);
  });

  it("has one code at a time, for 15 minutes", async () => {
    await ask({ email });
    const first = codeFor(email);
    await ask({ email });
    const second = codeFor(email);
    expect((await accept(newAccount(first === second ? otherThan(first) : first))).body.erro).toEqual(refusals.codigo);
    await owner`update verification set "expiresAt" = "expiresAt" - interval '15 minutes' where identifier = ${identifier()}`;
    expect((await accept(newAccount(second))).body.erro).toEqual(refusals.codigo);
  });

  it("leaves one code good when three are asked for at the same moment", async () => {
    const before = mailTo(email).length;
    await Promise.all([1, 2, 3].map(() => ask({ email })));
    expect(mailTo(email)).toHaveLength(before + 3);
    expect(await owner`select from verification where identifier = ${identifier()}`).toHaveLength(1);
    const codes = [...new Set(mailTo(email).map(({ text }) => /^\d{6}$/m.exec(text)?.[0] ?? ""))];
    const statuses = [];
    for (const code of codes) statuses.push((await accept(newAccount(code))).status);
    // After the good one, the invite itself is used.
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
  });

  it("closes the code after 5 errors, whoever makes them, even for the right one", async () => {
    await ask({ email });
    const code = codeFor(email);
    for (let time = 0; time < 5; time++) expect((await accept(newAccount(otherThan(code)))).body.erro).toEqual(refusals.codigo);
    expect((await accept(newAccount(code))).body.erro).toEqual(refusals.tentativas);
    expect(await links()).toHaveLength(0);
  });

  it("limits the messages by address and by invite", async () => {
    const others = await Promise.all([1, 2, 3, 4, 5, 6].map(async () => makeToken(arena, await makeRecord(arena, somePhone()))));
    const byAddress = [];
    for (const invite of others) byAddress.push((await ask({ email }, browser(), at(invite))).status);
    expect(byAddress).toEqual([200, 200, 200, 200, 200, 429]);
    const byInvite = [];
    for (let time = 0; time < 6; time++) byInvite.push((await ask({ email: `${time}${email}` })).status);
    expect(byInvite).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it.each([
    ["is made", () => makeAccount("com e-mail")],
    ["gets that e-mail by a change", async () => (await makePerson(await makeArena())).conta],
  ])("fails like a wrong code when another account %s in the meantime", async (_case, make) => {
    await ask({ email });
    const conta = await make();
    await owner`update "user" set email = ${email} where id = ${conta}`;
    expect((await accept(newAccount(codeFor(email)))).body.erro).toEqual(refusals.codigo);
    expect(await links()).toHaveLength(0);
    expect(await accountsWith(email)).toHaveLength(1);
  });

  it("stops when the invite is voided after the code, with no account left behind", async () => {
    await ask({ email });
    await owner`update convites set anulado_em = now() where token_hash = ${hashOf(token)}`;
    expect((await accept(newAccount(codeFor(email)))).body.erro).toEqual(refusals.convite);
    expect(await accountsWith(email)).toHaveLength(0);
  });

  it("only one of two at the same moment goes through, with the same code or with two e-mails", async () => {
    await ask({ email });
    const code = codeFor(email);
    const same = await Promise.all([1, 2].map(() => accept(newAccount(code))));
    expect(same.map(({ status }) => status === 200).toSorted()).toEqual([false, true]);

    const second = await makeToken(arena, await makeRecord(arena, somePhone()));
    const addresses = [`a${email}`, `b${email}`];
    for (const address of addresses) await ask({ email: address }, browser(), at(second));
    const both = await Promise.all(addresses.map((address) => accept(newAccount(codeFor(address), { email: address }), browser(), at(second))));
    expect(both.map(({ status }) => status).toSorted()).toEqual([200, 410]);
    expect((await Promise.all(addresses.map(accountsWith))).flat()).toHaveLength(1);
  });

  it("refuses an easy password without spending the code", async () => {
    await ask({ email });
    const code = codeFor(email);
    for (const senha of ["flamengo2026", "Arena de Teste", email]) expect((await accept(newAccount(code, { senha }))).body.erro).toEqual(refusals.senha_comum);
    expect((await accept(newAccount(code))).status).toBe(200);
  });
});

describe("an e-mail that already has an account (A-23)", () => {
  it("gets the same answer, and only the message says it, with the way to go on", async () => {
    const known = await makePerson(await makeArena());
    const [free, taken] = [await ask({ email }), await ask({ email: known.email })];
    expect(taken).toMatchObject({ status: free.status, body: { enviado_para: maskEmail(known.email) } });
    expect([...taken.headers]).toEqual([...free.headers]);
    const [message] = mailTo(known.email);
    expect(message?.text).not.toMatch(/^\d{6}$/m);
    expect(message?.text).toContain(`/${arena.slug}/convite/${token}`);
  });

  it("cannot be used as a new account, not even with the code that nobody saw", async () => {
    const known = await makePerson(await makeArena());
    const code = await asAuth({}, (tx) => createCode(tx, env, ["aceitar_convite", hashOf(token), known.email], known.conta));
    expect((await accept(newAccount(code, { email: known.email }))).body.erro).toEqual(refusals.codigo);
    expect(await links()).toHaveLength(0);
  });
});

describe("a new account with only a phone", () => {
  it("comes in without a code, only in this arena, and the record says the manager delivered it", async () => {
    const page = browser();
    expect((await accept(byPhone, page)).status).toBe(200);
    expect((await page.call("GET /eu")).body).toMatchObject({ email: null, telefones: [{ telefone: `(••) •••••-${telefone.slice(-4)}` }] });
    expect((await enter(browser(), telefone, PASSWORD, arena.slug)).status).toBe(200);
    expect(await owner`select canal from aceites where quem_id = ${pessoa}`).toEqual([{ canal: "entregue_pelo_gestor" }]);

    // With this account it cannot go to another arena: a new access there, or an e-mail first.
    const other = await makeArena();
    const params = at(await makeToken(other, await makeRecord(other, somePhone())), other);
    expect((await ask({}, page, params)).body.erro).toEqual(refusals.conta_so_telefone);
    expect((await accept({ como: "conta", codigo: "000000", senha: OTHER_PASSWORD }, page, params)).body.erro).toEqual(refusals.conta_so_telefone);
  });

  it("has one refusal when the phone is of someone else in the arena, or is missing", async () => {
    const holder = await makeRecord(arena, telefone);
    await makeLink(arena, holder, await makeAccount("com e-mail"), "aluno");
    await owner`insert into logins_telefone (arena_id, telefone, pessoa_id, conta_id) select arena_id, ${telefone}, pessoa_id, conta_id from vinculos where pessoa_id = ${holder}`;
    const without = await makeToken(arena, await makeRecord(arena));
    for (const params of [at(), at(without)]) expect((await accept(byPhone, browser(), params)).body.erro).toEqual(refusals.convite_por_telefone);
    expect(await links()).toHaveLength(0);
  });
});

describe("an account that already existed", () => {
  it("needs to be signed in, with a code of now and a new password", async () => {
    const known = await makePerson(await makeArena());
    expect((await accept(withAccount("000000"))).status).toBe(401);
    const page = await signedIn(known.email);
    expect((await accept(withAccount("000000"), page)).body.erro).toEqual(refusals.codigo);
    expect((await ask({}, page)).body).toEqual({ enviado_para: maskEmail(known.email) });
    const code = codeFor(known.email);
    expect((await accept(withAccount(code, { senha: PASSWORD }), page)).body.erro).toEqual(refusals.senha_repetida);
    expect((await accept(withAccount(code), page)).status).toBe(200);
    expect((await page.call("GET /eu/vinculos")).body.vinculos).toHaveLength(2);
  });

  it("without any active access signs in at /entrar, is refused in the arena, and comes in by the invite", async () => {
    const conta = await makeAccount("com e-mail");
    await setPassword(conta);
    const address = await emailOf(conta);
    const page = await signedIn(address);
    expect((await page.call("GET /:arena/gestor/equipe", { params: { arena: arena.slug } })).body.erro?.codigo).toBe("sem_permissao");
    await ask({}, page);
    expect((await accept(withAccount(codeFor(address)), page)).status).toBe(200);
    expect(await links()).toMatchObject([{ conta_id: conta, situacao: "ativo" }]);
  });

  it("closes to whoever made it (A-01): old password, old session and old temporary password fail in both arenas", async () => {
    // The manager of A opens the link in the place of the person, keeps the password, and stays signed in.
    const first = await makeArena();
    const manager = await makePerson(first, "gestor");
    const inFirst = await makeRecord(first, somePhone());
    const params = at(await makeToken(first, inFirst), first);
    await ask({ email }, browser(), params);
    const spy = browser();
    expect((await accept(newAccount(codeFor(email)), spy, params)).status).toBe(200);

    // The person, who owns the e-mail, accepts B.
    const page = await signedIn(email);
    await ask({}, page);
    expect((await accept(withAccount(codeFor(email)), page)).status).toBe(200);

    for (const where of [first, arena]) {
      expect((await enter(browser(), email, PASSWORD, where.slug)).status).toBe(401);
      expect((await enter(browser(), email, OTHER_PASSWORD, where.slug)).status).toBe(200);
    }
    expect((await spy.call("GET /eu")).status).toBe(401);
    const managerPage = await signedIn(manager.email);
    const provisional = await managerPage.call("POST /:arena/gestor/pessoas/:id/senha-provisoria", { params: { arena: first.slug, id: inFirst } });
    expect(provisional.body.erro).toEqual(refusals.provisoria);
  });

  it("a temporary password from before does not open anything after the person has an e-mail and another arena (A-01)", async () => {
    const first = await makeArena();
    const manager = await signedIn((await makePerson(first, "gestor")).email);
    const phoneOnly = await makePerson(first, "aluno", "sem e-mail");
    const { body } = await manager.call("POST /:arena/gestor/pessoas/:id/senha-provisoria", { params: { arena: first.slug, id: phoneOnly.pessoa } });
    const provisional = String(body.senha);
    const page = browser();
    await enter(page, phoneOnly.telefone, provisional, first.slug);
    await page.call("POST /senha/nova", { body: { como: "provisoria", senha: PASSWORD } });
    await page.call("POST /eu/email/codigo", { body: { senha_atual: PASSWORD, email } });
    await page.call("PUT /eu/email", { body: { email, codigo: codeFor(email), senha: OTHER_PASSWORD } });
    await ask({}, page);
    expect((await accept(withAccount(codeFor(email), { senha: "vento forte na praia" }), page)).status).toBe(200);
    for (const [login, where] of [[phoneOnly.telefone, first], [telefone, arena]] as const) {
      expect((await enter(browser(), login, provisional, where.slug)).status).toBe(401);
      expect((await enter(browser(), login, "vento forte na praia", where.slug)).status).toBe(200);
    }
  });

  it("made with the e-mail of the manager does not take the person to B, and nothing is saved (test 4)", async () => {
    // The person knows the password, but the code goes to the manager.
    const made = await makePerson(await makeArena());
    const page = await signedIn(made.email);
    await ask({}, page);
    expect((await accept(withAccount(otherThan(codeFor(made.email))), page)).body.erro).toEqual(refusals.codigo);
    expect(await links()).toHaveLength(0);
    expect((await enter(browser(), made.email, PASSWORD)).status).toBe(200);
    expect((await page.call("GET /eu")).status).toBe(200);
  });

  it("asks a manager of any arena for 12 characters, only after the right code", async () => {
    const manager = await makePerson(await makeArena(), "gestor");
    const page = await signedIn(manager.email);
    await ask({}, page);
    const code = codeFor(manager.email);
    expect((await accept(withAccount(otherThan(code), { senha: "rede alta9" }), page)).body.erro).toEqual(refusals.codigo);
    expect((await accept(withAccount(code, { senha: "rede alta9" }), page)).body.erro).toEqual(refusals.senha_curta_gestor);
    expect((await accept(withAccount(code), page)).status).toBe(200);
  });

  it("of Nexa stays out of every arena, with nothing changed", async () => {
    const nexa = await makeNexa();
    await owner`update "user" set "twoFactorEnabled" = true where id = ${nexa.conta}`;
    const page = browser();
    const { token: open } = await asAuth({}, async (tx) => (await import("@/server/auth/session")).openSession(tx, env, nexa.conta, { nexa: true }));
    const { generateSignedCookie } = await import("hono/cookie");
    const cookie = await generateSignedCookie("nx_sessao", open, env.BETTER_AUTH_SECRET, { prefix: "host" });
    page.jar.set("__Host-nx_sessao", cookie.split(";")[0]?.split("=").slice(1).join("=") ?? "");
    await ask({}, page);
    expect((await accept(withAccount(codeFor(nexa.email)), page)).body.erro).toEqual(refusals.convite);
    expect(await sessionsOf(nexa.conta)).toHaveLength(1);
    expect(await links()).toHaveLength(0);
  });
});

describe("the invite of a manager", () => {
  let invite: string;
  beforeEach(async () => {
    invite = await makeToken(arena, await makeRecord(arena, somePhone()), "gestor");
  });

  it("is only by e-mail, with 12 characters, and with the person saying they are an adult", async () => {
    expect((await look(invite)).body).toMatchObject({ papel: "gestor", telefone: null });
    await ask({ email }, browser(), at(invite));
    const code = codeFor(email);
    const fields = async (body: object) => Object.keys((await accept(body, browser(), at(invite))).body.erro?.campos ?? {});
    expect(await fields(byPhone)).toEqual(["como"]);
    expect(await fields(newAccount(code))).toEqual(["maior_de_18"]);
    expect(await fields(newAccount(code, { maior_de_18: false }))).toEqual(["maior_de_18"]);
    expect(await fields(newAccount(code, { maior_de_18: true, senha: "rede alta9" }))).toEqual(["senha"]);
    const page: Browser = browser();
    const { body } = await accept(newAccount(code, { maior_de_18: true }), page, at(invite));
    expect(body).toMatchObject({ vinculo: { papel: "gestor" } });
    expect((await page.call("GET /:arena/gestor/equipe", { params: { arena: arena.slug } })).status).toBe(200);
    expect(await owner`select documento from aceites where arena_id = ${arena.id} order by documento`).toEqual([{ documento: "maior_de_18" }, { documento: "termos_de_uso" }]);
  });
});
