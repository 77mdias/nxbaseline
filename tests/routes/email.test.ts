import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { maskEmail, refusals } from "@/contracts/acesso";
import { SUPPORT_CONTACT } from "@/lib/support";
import { sql } from "drizzle-orm";
import { asApp } from "../db/connection";
import { makeArena, only, owner } from "../db/fixtures";
import { browser } from "./client";
import { codeFor, mailTo, otherThan } from "./mail";
import { type Arena, emailOf, enter, makeNexa, makePerson, nexaSignedIn, OTHER_PASSWORD, PASSWORD, PASSWORD_HASH, type Person, sessionsOf, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

let arena: Arena;
let person: Person;
let page: ReturnType<typeof browser>;
let email: string;
beforeEach(async () => {
  arena = await makeArena();
  person = await makePerson(arena);
  page = await signedIn(person.email);
  email = `nova-${randomUUID()}@exemplo.example`;
});
afterEach(() => void vi.restoreAllMocks());

const ask = (senha_atual = PASSWORD, from = page, to = email) => from.call("POST /eu/email/codigo", { body: { senha_atual, email: to } });
const save = (codigo: string, from = page, to = email, senha = OTHER_PASSWORD) => from.call("PUT /eu/email", { body: { email: to, codigo, senha } });

describe("changing the e-mail", () => {
  it("takes the current password, the code of the new address and a new password, and keeps only this device in", async () => {
    const elsewhere = await signedIn(person.email);
    expect((await ask()).body).toEqual({ enviado_para: maskEmail(email) });
    expect(await emailOf(person.conta)).toBe(person.email);

    expect((await save(codeFor(email))).body).toEqual({ ok: true });
    expect((await page.call("GET /eu")).body).toMatchObject({ email });
    expect((await elsewhere.call("GET /eu")).status).toBe(401);
    expect(await sessionsOf(person.conta)).toHaveLength(1);
    expect((await enter(browser(), email, OTHER_PASSWORD)).status).toBe(200);
    for (const [login, senha] of [[person.email, OTHER_PASSWORD], [email, PASSWORD]] as const) expect((await enter(browser(), login, senha)).status).toBe(401);

    const [notice] = mailTo(person.email);
    expect(notice?.subject).toBe("O e-mail da sua conta mudou");
    expect(notice?.text).toContain(SUPPORT_CONTACT);
    expect(notice?.text).not.toContain(email);
    expect(await owner`select evento from registros_acesso where conta_id = ${person.conta} and evento like '%trocad%' order by evento`).toMatchObject([{ evento: "email_trocado" }, { evento: "senha_trocada" }]);
  });

  it("is refused to an open session without the current password (test 6)", async () => {
    expect((await ask("não é a senha")).body.erro).toEqual(refusals.senha_atual);
    expect(mailTo(email)).toEqual([]);
    expect((await save("000000")).body.erro).toEqual(refusals.codigo);
    expect(await emailOf(person.conta)).toBe(person.email);
    for (let time = 0; time < 4; time++) await ask("não é a senha");
    expect((await ask()).body.erro).toEqual(refusals.tentativas);
  });

  it("voids the code of a new password that someone had asked for (test 5)", async () => {
    await browser().call("POST /senha/codigo", { body: { email: person.email } });
    const old = codeFor(person.email);
    await ask();
    expect((await save(codeFor(email))).status).toBe(200);
    for (const address of [person.email, email]) {
      const { body } = await browser().call("POST /senha/nova", { body: { como: "codigo", email: address, codigo: old, senha: PASSWORD } });
      expect(body.erro).toEqual(refusals.codigo);
    }
  });

  it("looks the same when the e-mail is of another account, and only the message says it", async () => {
    const other = await makePerson(arena);
    const [free, taken] = [await ask(), await ask(PASSWORD, page, other.email)];
    expect(taken.body).toEqual({ enviado_para: maskEmail(other.email) });
    expect([...taken.headers]).toEqual([...free.headers]);
    expect(mailTo(other.email)).toMatchObject([{ subject: "Este e-mail já tem uma conta", text: expect.not.stringMatching(/\d{6}/) }]);
    expect((await save("000000", page, other.email)).body.erro).toEqual(refusals.codigo);
  });

  it("fails like a wrong code when another account takes the e-mail in the meantime, with nothing changed", async () => {
    await ask();
    const other = await makePerson(arena);
    await owner`update "user" set email = ${email} where id = ${other.conta}`;
    expect((await save(codeFor(email))).body.erro).toEqual(refusals.codigo);
    expect(await emailOf(person.conta)).toBe(person.email);
    expect(only(await owner`select password from account where "userId" = ${person.conta}`)).toEqual({ password: PASSWORD_HASH });
    expect((await page.call("GET /eu")).status).toBe(200);
  });

  it("binds the code to that e-mail and that account, and a refused password does not spend it", async () => {
    await ask();
    const code = codeFor(email);
    const stranger = await signedIn((await makePerson(arena)).email);
    expect((await save(code, stranger)).body.erro).toEqual(refusals.codigo);
    expect((await save(code, page, `outra-${email}`)).body.erro).toEqual(refusals.codigo);
    expect((await save(otherThan(code))).body.erro).toEqual(refusals.codigo);
    expect((await save(code, page, email, PASSWORD)).body.erro).toEqual(refusals.senha_repetida);
    expect((await save(code, page, email, email)).body.erro).toEqual(refusals.senha_comum);
    expect((await save(code)).status).toBe(200);
  });

  it("of a Nexa account tells the old address, in words that are for Nexa", async () => {
    const nexa = await makeNexa();
    const { page: panel } = await nexaSignedIn(nexa);
    expect((await ask(PASSWORD, panel)).status).toBe(200);
    expect((await save(codeFor(email), panel)).status).toBe(200);
    // It stays in, at the panel, with the session the change opened.
    expect((await panel.call("GET /nexa/arenas")).status).toBe(200);
    const notice = mailTo(nexa.email).at(-1);
    expect(notice).toMatchObject({ subject: "Mudança na sua conta da Nexa", text: expect.stringContaining("O e-mail e a senha") });
    expect(notice?.text).not.toContain(email);
  });

  it("refuses the same e-mail", async () => {
    expect((await ask(PASSWORD, page, person.email)).body.erro).toEqual(refusals.mesmo_email);
  });
});

describe("adding the first e-mail", () => {
  it("ends the phone-only kind of account, and no temporary password works from then on (test 2)", async () => {
    const manager = await makePerson(arena, "gestor");
    const phoneOnly = await makePerson(arena, "aluno", "sem e-mail");
    const prepare = () =>
      asApp({ arenaId: arena.id, contaId: manager.conta }, async (tx) =>
        only(await tx.execute<{ feita: boolean }>(sql`select preparar_provisoria(${phoneOnly.pessoa}, ${PASSWORD_HASH}) as feita`)),
      );
    // The manager makes one, the person replaces it and confirms an e-mail.
    expect(await prepare()).toEqual({ feita: true });
    const phone = await signedIn(phoneOnly.telefone, arena.slug);
    expect((await phone.call("POST /senha/nova", { body: { como: "provisoria", senha: OTHER_PASSWORD } })).status).toBe(200);
    expect((await phone.call("GET /eu")).body).toMatchObject({ email: null, telefones: [{ arena: { slug: arena.slug } }] });
    expect((await ask(OTHER_PASSWORD, phone)).status).toBe(200);
    expect((await save(codeFor(email), phone, email, "vento forte na praia")).status).toBe(200);
    // There was no address before to be told about it.
    expect(mailTo(phoneOnly.email)).toEqual([]);

    expect((await enter(browser(), phoneOnly.telefone, PASSWORD, arena.slug)).status).toBe(401);
    expect(await prepare()).toEqual({ feita: false });
    expect((await enter(browser(), phoneOnly.telefone, "vento forte na praia", arena.slug)).status).toBe(200);
  });

  it("a temporary password still waiting stops when the e-mail is confirmed some other way", async () => {
    const manager = await makePerson(arena, "gestor");
    const phoneOnly = await makePerson(arena, "aluno", "sem e-mail");
    await asApp({ arenaId: arena.id, contaId: manager.conta }, (tx) => tx.execute(sql`select preparar_provisoria(${phoneOnly.pessoa}, ${PASSWORD_HASH})`));
    const session = await signedIn(phoneOnly.telefone, arena.slug);
    await owner`update "user" set email = ${email}, "emailVerified" = true, trocar_senha = false where id = ${phoneOnly.conta}`;
    expect((await session.call("POST /senha/nova", { body: { como: "provisoria", senha: OTHER_PASSWORD } })).status).toBe(401);
  });
});
