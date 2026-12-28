import crypto, { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusals } from "@/contracts/acesso";
import { asAuth } from "../db/connection";
import { makeArena, overlap, owner } from "../db/fixtures";
import { createCode } from "@/server/auth/codes";
import { keyedHash } from "@/server/auth/hash";
import type { Tx } from "@/server/db";
import { browser, env, nexaBrowser } from "./client";
import { codeFor, mail, mailTo, otherThan } from "./mail";
import { type Arena, enter, makeNexa, makePerson, OTHER_PASSWORD, PASSWORD, type Person, sessionsOf, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

let arena: Arena;
let person: Person;
beforeEach(async () => {
  arena = await makeArena();
  person = await makePerson(arena);
});
afterEach(() => void vi.restoreAllMocks());

const ask = async (email: string, page = browser()) => (await page.call("POST /senha/codigo", { body: { email } })).status;
const change = (email: string, codigo: string, senha: string, page = browser()) => page.call("POST /senha/nova", { body: { como: "codigo", email, codigo, senha } });

describe("asking for a code", () => {
  it("answers the same with and without an account, and only the message differs", async () => {
    const noEmail = await makePerson(arena, "aluno", "sem e-mail");
    const nobody = `${randomUUID()}@exemplo.example`;
    const answers = [];
    for (const email of [person.email, nobody]) {
      const { status, body, headers } = await browser().call("POST /senha/codigo", { body: { email } });
      answers.push({ status, body, headers: [...headers] });
    }
    expect(answers[0]).toMatchObject({ status: 200, body: { ok: true } });
    expect(answers[1]).toEqual(answers[0]);
    expect(mailTo(nobody)).toEqual([]);
    expect(mailTo(person.email)).toHaveLength(1);
    // Test 8: the invented address of who has no e-mail is not even an address here.
    const { status, body } = await browser().call("POST /senha/codigo", { body: { email: noEmail.email } });
    expect({ status, campos: Object.keys(body.erro?.campos ?? {}) }).toEqual({ status: 400, campos: ["email"] });
  });

  it("does not wait for the message, and a failure to send it never shows", async () => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    mail.mockRejectedValueOnce(new Error(`refused: ${person.email}`));
    expect(await ask(person.email)).toBe(200);
    expect(lines.mock.calls).toEqual([[JSON.stringify({ evento: "codigo_recuperar", resultado: "falhou" })]]);
  });

  it("closes after 5 messages to the same address, with or without an account", async () => {
    for (const email of [person.email, `${randomUUID()}@exemplo.example`]) {
      const statuses = [];
      for (let time = 0; time < 6; time++) statuses.push(await ask(email));
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    }
    expect(mailTo(person.email)).toHaveLength(5);
  });

  it("keeps neither the code nor the address readable in the database, and never writes them in the subject", async () => {
    await ask(person.email);
    const code = codeFor(person.email);
    const rows = await owner`select identifier, value from verification where conta_id = ${person.conta}`;
    expect(rows).toHaveLength(1);
    for (const secret of [code, person.email]) expect(JSON.stringify(rows)).not.toContain(secret);
    expect(mailTo(person.email)[0]?.subject).not.toMatch(/\d/);
  });
});

describe("a new password with the code", () => {
  it("signs in here, and ends everything from before: password, sessions and other codes", async () => {
    const old = await signedIn(person.email);
    const other = await asAuth({}, (tx) => createCode(tx, env, ["confirmar_email", person.conta, "outro@exemplo.example"], person.conta));
    await ask(person.email);
    const page = browser();
    const { status, body } = await change(person.email, codeFor(person.email), OTHER_PASSWORD, page);
    expect({ status, body }).toMatchObject({ status: 200, body: { passo: "pronto", vinculos: [{ papel: "aluno" }], provisoria_gerada_em: null } });
    expect((await page.call("GET /eu")).status).toBe(200);
    expect((await old.call("GET /eu")).status).toBe(401);
    expect(await sessionsOf(person.conta)).toHaveLength(1);
    expect((await enter(browser(), person.email, PASSWORD)).status).toBe(401);
    expect((await enter(browser(), person.telefone, OTHER_PASSWORD, arena.slug)).status).toBe(200);
    expect((await page.call("PUT /eu/email", { body: { email: "outro@exemplo.example", codigo: other, senha: PASSWORD } })).body.erro).toEqual(refusals.codigo);
  });

  it("works once, for 15 minutes, and only the last one", async () => {
    await ask(person.email);
    const first = codeFor(person.email);
    await ask(person.email);
    const second = codeFor(person.email);
    // One time in a million both are the same.
    const replaced = first === second ? otherThan(second) : first;
    expect((await change(person.email, replaced, OTHER_PASSWORD)).body.erro).toEqual(refusals.codigo);
    expect((await change(person.email, second, OTHER_PASSWORD)).status).toBe(200);
    expect((await change(person.email, second, PASSWORD)).body.erro).toEqual(refusals.codigo);

    await ask(person.email);
    await owner`update verification set "expiresAt" = "expiresAt" - interval '15 minutes' where conta_id = ${person.conta}`;
    expect((await change(person.email, codeFor(person.email), PASSWORD)).body.erro).toEqual(refusals.codigo);
  });

  it("keeps one code when two are asked for at the same moment", async () => {
    const make = (tx: Tx) => createCode(tx, env, ["recuperar", person.email], person.conta);
    const [, last] = await overlap(make, make, [{}, {}]);
    expect(await owner`select from verification where conta_id = ${person.conta}`).toHaveLength(1);
    expect((await change(person.email, last.status === "fulfilled" ? last.value : "", OTHER_PASSWORD)).status).toBe(200);
  });

  it("only one of two uses at the same moment goes through", async () => {
    await ask(person.email);
    const code = codeFor(person.email);
    const answers = await Promise.all([OTHER_PASSWORD, `${OTHER_PASSWORD} 2`].map((senha) => change(person.email, code, senha)));
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 400]);
    expect(await sessionsOf(person.conta)).toHaveLength(1);
  });

  it("fails after 5 errors, even with the right code, and the same without an account", async () => {
    await ask(person.email);
    const code = codeFor(person.email);
    const nobody = `${randomUUID()}@exemplo.example`;
    for (const email of [person.email, nobody]) {
      const wrong = [];
      for (let time = 0; time < 5; time++) wrong.push(await change(email, otherThan(code), OTHER_PASSWORD));
      for (const { status, body } of wrong) expect({ status, erro: body.erro }).toEqual({ status: 400, erro: refusals.codigo });
      expect((await change(email, code, OTHER_PASSWORD)).body.erro).toEqual(refusals.tentativas);
    }
    // The count starts again at each error, so it never ends before the code does.
    await owner`update tentativas_login set janela_inicio = janela_inicio - interval '14 minutes' where chave_hash = ${keyedHash(env, ["codigo", "recuperar", person.email])}`;
    expect((await change(person.email, code, OTHER_PASSWORD)).status).toBe(429);
  });

  it("is not good for another purpose", async () => {
    await ask(person.email);
    const page = await signedIn(person.email);
    const { body } = await page.call("PUT /eu/email", { body: { email: person.email, codigo: codeFor(person.email), senha: OTHER_PASSWORD } });
    expect(body.erro).toEqual(refusals.codigo);
  });
});

describe("the rules of a new password", () => {
  it("say who the person is only after the right code, and do not spend it", async () => {
    const manager = await makePerson(arena, "gestor");
    const nexa = await makeNexa();
    for (const [email, short, refusal, long, page] of [
      [manager.email, "rede alta9", refusals.senha_curta_gestor, "rede bem alta 9", browser()],
      [nexa.email, "rede alta 9999", refusals.senha_curta_nexa, "rede bem alta 9999", nexaBrowser()],
    ] as const) {
      await ask(email, page);
      const code = codeFor(email);
      expect((await change(email, otherThan(code), short, page)).body.erro).toEqual(refusals.codigo);
      // More refusals than the limit of errors: none of them counts, because the code was right.
      for (let time = 0; time < 5; time++) expect((await change(email, code, short, page)).body.erro).toEqual(refusal);
      expect((await change(email, code, long, page)).status).toBe(200);
    }
    // Whoever takes care of Nexa is told of it, and nobody else.
    expect(mailTo(nexa.email).map(({ subject }) => subject)).toEqual(["Código para criar uma senha nova", "Mudança na sua conta da Nexa"]);
    expect(mailTo(manager.email)).toHaveLength(1);
  });

  it("refuse the current one, the ones many people use, and what is known about the person", async () => {
    await ask(person.email);
    const code = codeFor(person.email);
    expect((await change(person.email, code, PASSWORD)).body.erro).toEqual(refusals.senha_repetida);
    for (const guess of ["flamengo2026", "Senha12345", "Arena de Teste", arena.slug, person.email, person.telefone, person.telefone.slice(3), "aaaaaaaaaaaa"]) {
      expect((await change(person.email, code, guess)).body.erro).toEqual(refusals.senha_comum);
    }
    // Shorter than anyone may use: this one says nothing about the person, so it comes before the code.
    const { body } = await change(person.email, "000000", "curta");
    expect(Object.keys(body.erro?.campos ?? {})).toEqual(["senha"]);
    expect((await change(person.email, code, "rede azul")).status).toBe(200);
  });

  it("cost no hash while the code is wrong", async () => {
    const scrypt = vi.spyOn(crypto, "scrypt");
    for (const email of [person.email, `${randomUUID()}@exemplo.example`]) await change(email, "000000", OTHER_PASSWORD);
    expect(scrypt).not.toHaveBeenCalled();
  });
});
