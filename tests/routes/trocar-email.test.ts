import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMAIL_CHANGE_REASONS, refusals } from "@/contracts/acesso";
import { createCode } from "@/server/auth/codes";
import { asAuth, hyperdrive } from "../db/connection";
import { makeArena, makeLink, makePerson as makeRecord, only, owner } from "../db/fixtures";
import { type Browser, browser, env } from "./client";
import { codeFor, mailTo } from "./mail";
import { type Arena, emailOf, enter, makeNexa, makePerson, nexaSignedIn, OTHER_PASSWORD, PASSWORD, PASSWORD_HASH, type Person, sessionsOf, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

/* Nexa changes the e-mail of someone who lost it, or whose e-mail somebody else changed. It never sets a password. */

let panel: Browser;
let nexa: Awaited<ReturnType<typeof makeNexa>>;
let arena: Arena;
let person: Person;
let email: string;
beforeEach(async () => {
  nexa = await makeNexa();
  ({ page: panel } = await nexaSignedIn(nexa));
  arena = await makeArena();
  person = await makePerson(arena);
  email = `nova-${randomUUID()}@exemplo.example`;
});
afterEach(() => void vi.restoreAllMocks());

const change = (email_atual: string, email_novo = email, motivo: string = "perdeu_acesso", more: Partial<typeof env> = {}) =>
  panel.call("POST /nexa/contas/trocar-email", { body: { email_atual, email_novo, motivo }, env: more });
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

  it.each(["user:UPDATE", "account:UPDATE", "session:DELETE", "verification:DELETE", "registros_acesso:INSERT", "auditoria:INSERT"])("changes nothing when it fails at %s", async (write) => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await signedIn(person.email);
    await askCode(person.email);
    const messages = mailTo(person.email).length;
    const broken = { DB_AUTH: hyperdrive("nx_auth", { "teste.falhar": write }) } as Partial<typeof env>;
    expect((await change(person.email, email, "perdeu_acesso", broken)).status).toBe(500);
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
