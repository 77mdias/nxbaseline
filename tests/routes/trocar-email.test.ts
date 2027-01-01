import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMAIL_CHANGE_REASONS, refusals } from "@/contracts/acesso";
import { SUPPORT_CONTACT } from "@/lib/support";
import { createCode } from "@/server/auth/codes";
import { asAuth, hyperdrive } from "../db/connection";
import { makeArena, makeLink, makePerson as makeRecord, only, owner } from "../db/fixtures";
import { type Browser, browser, env, nexaBrowser, type Reply } from "./client";
import { codeFor, mailTo } from "./mail";
import { appCode, type Arena, emailOf, enter, freshCode, makeNexa, makePerson, nexaSignedIn, OTHER_PASSWORD, PASSWORD, PASSWORD_HASH, type Person, sessionsOf, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

/* Nexa changes the e-mail of someone who lost it, or whose e-mail somebody else changed. It never sets a password. */

let panel: Browser;
let uri: string;
let reserves: string[];
/** The one that opened the session of `panel`. */
let signedInWith: string;
let nexa: Awaited<ReturnType<typeof makeNexa>>;
let arena: Arena;
let person: Person;
let email: string;
beforeEach(async () => {
  nexa = await makeNexa();
  ({ page: panel, uri, reserves, code: signedInWith } = await nexaSignedIn(nexa));
  arena = await makeArena();
  person = await makePerson(arena);
  email = `nova-${randomUUID()}@exemplo.example`;
});
afterEach(() => void vi.restoreAllMocks());

const changeWith = (codigo: string | undefined, email_atual = person.email, email_novo = email, motivo: string = "perdeu_acesso", more: Partial<typeof env> = {}) =>
  panel.call("POST /nexa/contas/trocar-email", { body: { email_atual, email_novo, motivo, codigo }, env: more });
const change = async (...[email_atual, email_novo, motivo]: [string, string?, string?]) => changeWith(await freshCode(nexa, uri), email_atual, email_novo, motivo);
const askCode = (address: string) => browser().call("POST /senha/codigo", { body: { email: address } });
const recover = (address: string, codigo: string, senha = OTHER_PASSWORD) => browser().call("POST /senha/nova", { body: { como: "codigo", email: address, codigo, senha } });
const passwordOf = async (conta: string) => only(await owner<{ password: string | null }[]>`select password from account where "userId" = ${conta}`).password;
const codesOf = (conta: string) => owner`select from verification where conta_id = ${conta}`;
const trail = (conta: string) => owner`
  select a.arena_id, a.acao, a.entidade, a.entidade_id, a.quem_id, a.campos_alterados, a.motivo from auditoria a
  join vinculos v on v.arena_id = a.arena_id and v.pessoa_id = a.entidade_id where v.conta_id = ${conta}`;
const NO_ACCOUNT = { codigo: "nao_encontrado", mensagem: "Não achamos conta com este e-mail." };

describe("changing a lost e-mail", () => {
  it.each(EMAIL_CHANGE_REASONS)("ends everything from before, and the person makes another password with the new e-mail (%s)", async (motivo) => {
    const [other, left] = [await makeArena(), await makeArena()];
    const there = await makeRecord(other);
    await makeLink(other, there, person.conta, "professor");
    await makeLink(left, await makeRecord(left), person.conta, "aluno", "inativo");
    const pages = [await signedIn(person.email), await signedIn(person.email)];
    await askCode(person.email);
    const old = codeFor(person.email);
    await pages[0]?.call("POST /eu/email/codigo", { body: { senha_atual: PASSWORD, email: `outra-${email}` } });

    const { status, body } = await change(person.email.toUpperCase(), email, motivo);
    expect({ status, body }).toEqual({ status: 200, body: { ok: true } });
    expect(await emailOf(person.conta)).toBe(email);

    for (const page of pages) expect((await page.call("GET /eu")).status).toBe(401);
    expect(await sessionsOf(person.conta)).toHaveLength(0);
    // Empty, and the row is still there for the next password.
    expect(await passwordOf(person.conta)).toBeFalsy();
    for (const [login, slug] of [[person.email], [email], [person.telefone, arena.slug]] as const) {
      for (const senha of [PASSWORD, " "]) expect((await enter(browser(), login, senha, slug)).status).toBe(401);
    }
    expect(await codesOf(person.conta)).toHaveLength(0);
    for (const address of [person.email, email]) expect((await recover(address, old)).body.erro).toEqual(refusals.codigo);

    // One line for each arena where the person comes in today, with no address and no sign of the other one.
    const line = { acao: "email_trocado_pela_nexa", entidade: "pessoas", quem_id: null, campos_alterados: ["email"], motivo };
    const lines = await trail(person.conta);
    expect(lines).toHaveLength(2);
    expect(lines).toEqual(expect.arrayContaining([{ arena_id: arena.id, entidade_id: person.pessoa, ...line }, { arena_id: other.id, entidade_id: there, ...line }]));
    // In the access log too, without the address of whoever did it, who is not the person.
    expect(await owner`select evento, ip from registros_acesso where conta_id = ${person.conta} and evento <> 'entrada'`).toEqual([{ evento: "email_trocado", ip: null }]);

    const notice = mailTo(person.email).at(-1);
    expect(notice?.subject).toBe("O e-mail da sua conta mudou");
    expect(notice?.text).toContain(SUPPORT_CONTACT);
    expect(notice?.text).not.toContain(email);
    expect(mailTo(email)).toEqual([]);

    await askCode(email);
    expect(JSON.stringify(mailTo(email))).not.toContain(person.email);
    // The password from before is good again only because the person chose it.
    expect((await recover(email, codeFor(email))).body).toMatchObject({ passo: "pronto", vinculos: [{}, {}] });
    expect((await enter(browser(), email, OTHER_PASSWORD)).status).toBe(200);
    expect((await enter(browser(), person.telefone, OTHER_PASSWORD, arena.slug)).status).toBe(200);
    // The old address no longer gets a code.
    const before = mailTo(person.email).length;
    await askCode(person.email);
    expect(mailTo(person.email)).toHaveLength(before);
  });

  it("closes a code that was being made for the old e-mail at the same moment", async () => {
    expect((await change(person.email)).status).toBe(200);
    // It was saved right after the others were voided.
    const codigo = await asAuth({}, (tx) => createCode(tx, env, ["recuperar", person.email], person.conta));
    expect((await recover(person.email, codigo)).body.erro).toEqual(refusals.codigo);
    expect(await passwordOf(person.conta)).toBeFalsy();
  });

  it.each(["user:UPDATE", "account:UPDATE", "session:DELETE", "verification:DELETE", "registros_acesso:INSERT", "auditoria:INSERT", "registros_nexa:INSERT"])("changes nothing when it fails at %s", async (write) => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await signedIn(person.email);
    await askCode(person.email);
    const messages = mailTo(person.email).length;
    // Only the session of the person: checking the code opens and erases one too.
    const [session] = await owner<{ id: string }[]>`select id from session where "userId" = ${person.conta}`;
    const broken = { DB_AUTH: hyperdrive("nx_auth", { "teste.falhar": write === "session:DELETE" ? `${write}:${session?.id}` : write }) } as Partial<typeof env>;
    const codigo = await freshCode(nexa, uri);
    expect((await changeWith(codigo, person.email, email, "perdeu_acesso", broken)).status).toBe(500);
    // It broke after the code, which stays spent.
    expect((await changeWith(codigo)).body.erro).toEqual(refusals.codigo_do_aplicativo);
    expect(await emailOf(person.conta)).toBe(person.email);
    expect(await passwordOf(person.conta)).toBe(PASSWORD_HASH);
    expect((await page.call("GET /eu")).status).toBe(200);
    expect(await codesOf(person.conta)).toHaveLength(1);
    expect(await trail(person.conta)).toHaveLength(0);
    expect(mailTo(person.email)).toHaveLength(messages);
    for (const secret of [person.email, email]) expect(JSON.stringify(lines.mock.calls)).not.toContain(secret);
    expect((await change(person.email)).status).toBe(200);
  });

  it("is refused when the new e-mail is of another account, with nothing changed for either", async () => {
    const other = await makePerson(arena);
    for (const taken of [other.email, nexa.email]) expect((await change(person.email, taken)).body.erro).toEqual(refusals.email_de_outra_conta);
    expect([await emailOf(person.conta), await emailOf(other.conta)]).toEqual([person.email, other.email]);
    expect(await passwordOf(person.conta)).toBe(PASSWORD_HASH);
    for (const address of [person.email, other.email]) expect(mailTo(address)).toEqual([]);
    expect(await trail(person.conta)).toHaveLength(0);
  });

  it("is refused for an account that does not exist, without a confirmed e-mail, or of Nexa: all the same", async () => {
    const pending = await makePerson(arena, "aluno", "sem e-mail");
    const address = `${pending.conta}@exemplo.example`;
    await owner`update "user" set email = ${address} where id = ${pending.conta}`;
    const { email: colleague, conta } = await makeNexa();
    for (const current of [`${randomUUID()}@exemplo.example`, address, colleague, nexa.email]) {
      expect(await change(current)).toMatchObject({ status: 404, body: { erro: NO_ACCOUNT } });
      expect(mailTo(current).filter(({ subject }) => subject === "O e-mail da sua conta mudou")).toEqual([]);
    }
    expect([await emailOf(pending.conta), await emailOf(conta)]).toEqual([address, colleague]);
    expect((await panel.call("GET /nexa/arenas")).status).toBe(200);
  });

  it("takes only a reason of the list, and an e-mail that is another one", async () => {
    expect(Object.keys((await change(person.email, email, "porque sim")).body.erro?.campos ?? {})).toEqual(["motivo"]);
    expect((await change(person.email, person.email)).body.erro?.campos).toEqual({ email_novo: "Use um e-mail diferente do atual." });
    expect(await passwordOf(person.conta)).toBe(PASSWORD_HASH);
  });
});

/** Far from any code near this time. */
const wrong = (index = 0) => appCode(uri, 50 + index);
const waiting = async () => (await owner`select from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()`).length;

/** All that the change would touch, and what tells the person about it. */
const everything = async ({ conta, email: address }: Person) => {
  const [found] = await owner`
    select u.email, a.password, (select jsonb_agg(s order by s.id) from session s where s."userId" = u.id) as sessoes,
      (select jsonb_agg(v order by v.id) from verification v where v.conta_id = u.id) as codigos,
      (select jsonb_agg(r order by r.id) from registros_acesso r where r.conta_id = u.id) as registros
    from "user" u join account a on a."userId" = u.id where u.id = ${conta}`;
  return { ...found, auditoria: await trail(conta), avisos: mailTo(address) };
};

describe("the code of the authenticator app (A-76)", () => {
  let before: Awaited<ReturnType<typeof everything>>;
  beforeEach(async () => {
    await signedIn(person.email);
    await askCode(person.email);
    before = await everything(person);
  });
  const expectRefused = async ({ status, body }: Reply) => {
    expect({ status, erro: body.erro }).toEqual({ status: 400, erro: refusals.codigo_do_aplicativo });
    expect(await everything(person)).toEqual(before);
  };
  it("is asked for, and a reserve code does not stand in for it", async () => {
    // There is something to lose in all of these tests.
    expect(before).toMatchObject({ sessoes: [{}], codigos: [{}], avisos: [{}] });
    for (const codigo of [undefined, "", reserves[0]]) {
      const { status, body } = await changeWith(codigo);
      expect({ status, campos: body.erro?.campos }).toEqual({ status: 400, campos: { codigo: "O código tem 6 números." } });
    }
    expect(await everything(person)).toEqual(before);
  });

  it("changes nothing when it is wrong, or of another account of Nexa", async () => {
    await expectRefused(await changeWith(wrong()));
    const other = await nexaSignedIn(await makeNexa());
    await expectRefused(await changeWith(appCode(other.uri, 1)));
    expect((await changeWith(appCode(uri, 1))).status).toBe(200);
  });

  it("is not the one that has just opened the session", async () => {
    await expectRefused(await changeWith(signedInWith));
    expect((await changeWith(appCode(uri, 1))).status).toBe(200);
  });

  it("is good for one change, and not to sign in after it", async () => {
    const other = await makePerson(arena);
    const codigo = appCode(uri, 1);
    expect((await changeWith(codigo, other.email)).status).toBe(200);
    await expectRefused(await changeWith(codigo));
    const page = nexaBrowser();
    await enter(page, nexa.email, PASSWORD);
    expect((await page.call("POST /2fa", { body: { acao: "confirmar", codigo } })).body.erro).toEqual(refusals.codigo_do_aplicativo);
  });

  it("stays spent when the change is refused", async () => {
    const other = await makePerson(arena);
    const codigo = appCode(uri, 1);
    expect((await changeWith(codigo, person.email, other.email)).body.erro).toEqual(refusals.email_de_outra_conta);
    await expectRefused(await changeWith(codigo));
  });

  it("lets only one of two at the same moment go on", async () => {
    const other = await makePerson(arena);
    const codigo = appCode(uri, 1);
    let answers: Promise<Reply>[] = [];
    await owner.begin(async (tx) => {
      await tx`select from "user" where id = ${nexa.conta} for no key update`;
      answers = [changeWith(codigo), changeWith(codigo, other.email, `outra-${email}`)];
      await expect.poll(waiting, { timeout: 20_000 }).toBe(2);
    });
    const [one, two] = await Promise.all(answers);
    expect([one?.status, two?.status].toSorted()).toEqual([200, 400]);
    expect((one?.status === 400 ? one : two)?.body.erro).toEqual(refusals.codigo_do_aplicativo);
    const changed = [(await emailOf(person.conta)) !== person.email, (await emailOf(other.conta)) !== other.email];
    expect(changed).toEqual([one?.status === 200, two?.status === 200]);
  });

  it("comes before the e-mail: when it is wrong, nobody learns which accounts exist", async () => {
    const other = await makePerson(arena);
    const cases = [[person.email], [`${randomUUID()}@exemplo.example`], [nexa.email], [person.email, other.email]] as const;
    const answers = [];
    for (const [index, [current, next]] of cases.entries()) {
      const { status, body, headers } = await changeWith(wrong(index), current, next);
      answers.push({ status, body, headers: [...headers] });
    }
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(answers[0]).toMatchObject({ status: 400, body: { erro: refusals.codigo_do_aplicativo } });
    expect(await everything(person)).toEqual(before);
  });

  it.each(["here", "at the sign-in"])("closes after 5 errors %s, for the right one too, and in both places", async (where) => {
    const page = nexaBrowser();
    await enter(page, nexa.email, PASSWORD);
    const confirm = (codigo: string) => page.call("POST /2fa", { body: { acao: "confirmar", codigo } });
    for (let time = 0; time < 5; time++) {
      const { body } = await (where === "here" ? changeWith(wrong(time)) : confirm(wrong(time)));
      expect(body.erro).toEqual(refusals.codigo_do_aplicativo);
    }
    const codigo = appCode(uri, 1);
    for (const { status, body, headers } of [await changeWith(codigo), await confirm(codigo)]) {
      expect({ status, erro: body.erro }).toEqual({ status: 429, erro: refusals.tentativas });
      expect(Number(headers.get("Retry-After"))).toBeGreaterThan(14 * 60);
    }
    expect(await everything(person)).toEqual(before);
  });

  it("does not count when it is right, and leaves every session of whoever asked open", async () => {
    const elsewhere = nexaBrowser();
    await enter(elsewhere, nexa.email, PASSWORD);
    expect((await elsewhere.call("POST /2fa", { body: { acao: "usar_reserva", codigo_reserva: reserves[0] } })).status).toBe(200);
    const sessions = await sessionsOf(nexa.conta);
    expect(sessions).toHaveLength(2);
    // More than the limit of errors.
    for (let time = 0; time < 6; time++) expect((await change(`${randomUUID()}@exemplo.example`)).body.erro).toEqual(NO_ACCOUNT);
    expect((await change(person.email)).status).toBe(200);
    expect(await sessionsOf(nexa.conta)).toEqual(sessions);
    for (const page of [panel, elsewhere]) expect((await page.call("GET /nexa/arenas")).status).toBe(200);
  });
});
