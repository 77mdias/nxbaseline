import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusals } from "@/contracts/acesso";
import { makeArena, only, owner } from "../db/fixtures";
import { type Browser, nexaBrowser } from "./client";
import { mailTo, otherThan } from "./mail";
import { appCode, copyOf, enter, makeNexa, makePerson, nexaSignedIn, PASSWORD, sessionsOf, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));
afterEach(() => void vi.restoreAllMocks());

const visitNexa = async (page: Browser) => (await page.call("GET /nexa/arenas")).status;

let nexa: Awaited<ReturnType<typeof makeNexa>>;
beforeEach(async () => {
  nexa = await makeNexa();
});

const turnOn = (page: Browser, senha = PASSWORD) => page.call("POST /2fa", { body: { acao: "ligar", senha } });
const confirm = (page: Browser, codigo: string) => page.call("POST /2fa", { body: { acao: "confirmar", codigo } });
const reserve = (page: Browser, codigo_reserva: string) => page.call("POST /2fa", { body: { acao: "usar_reserva", codigo_reserva } });

/** Signs in for the first time, up to the end. */
const configured = () => nexaSignedIn(nexa);

describe("a Nexa account", () => {
  it("gets no session with the password alone, even without any access to an arena", async () => {
    const page = nexaBrowser();
    const { status, body } = await enter(page, nexa.email, PASSWORD);
    expect({ status, body }).toEqual({ status: 200, body: { passo: "segundo_fator", configurado: false } });
    expect([...page.jar.keys()]).toEqual(["__Host-nx_segundo_fator"]);
    expect((await page.call("GET /eu")).status).toBe(401);
    expect(await sessionsOf(nexa.conta)).toHaveLength(0);
    // Every step of the first time leaves no session behind either.
    expect((await turnOn(page)).status).toBe(200);
    expect(await sessionsOf(nexa.conta)).toHaveLength(0);
  });

  it("turns the second factor on, and from then on comes in with a code, for 12 hours", async () => {
    const { page, uri, reserves } = await configured();
    expect(new URL(uri).pathname).toContain("NxBaseline");
    expect(reserves.length).toBeGreaterThan(4);
    expect([...page.jar.keys()]).toEqual(["__Host-nx_sessao"]);
    expect((await page.call("GET /eu")).body).toEqual({ email: nexa.email, telefones: [] });
    const session = only(await sessionsOf(nexa.conta));
    expect(session.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(12 * 3_600_000);

    const later = nexaBrowser();
    expect((await enter(later, nexa.email, PASSWORD)).body).toEqual({ passo: "segundo_fator", configurado: true });
    expect((await confirm(later, appCode(uri, 1))).body).toEqual({ passo: "pronto", vinculos: [], provisoria_gerada_em: null });
    // Coming in somewhere else does not end the first one.
    expect((await page.call("GET /eu")).status).toBe(200);
    expect(await sessionsOf(nexa.conta)).toHaveLength(2);
  });

  it("does not take the same code twice", async () => {
    const { uri } = await configured();
    const code = appCode(uri, 1);
    const [first, second] = [nexaBrowser(), nexaBrowser()];
    for (const page of [first, second]) await enter(page, nexa.email, PASSWORD);
    expect((await confirm(first, code)).status).toBe(200);
    expect((await confirm(second, code)).body.erro).toEqual(refusals.codigo_do_aplicativo);
  });

  it("asks for the password again to turn it on, and never turns on another one over it", async () => {
    const page = nexaBrowser();
    await enter(page, nexa.email, PASSWORD);
    expect((await turnOn(page, "não é a senha")).body.erro).toEqual(refusals.senha_do_gestor);
    await configured();
    const again = nexaBrowser();
    await enter(again, nexa.email, PASSWORD);
    expect((await turnOn(again)).body.erro).toEqual(refusals.segundo_fator_ligado);
  });

  it("starts over with another key while it was not confirmed, and no reserve code works before that", async () => {
    const page = nexaBrowser();
    await enter(page, nexa.email, PASSWORD);
    const first = (await turnOn(page)).body as unknown as { uri: string; codigos_reserva: string[] };
    expect((await reserve(page, first.codigos_reserva[0] ?? "")).body.erro).toEqual(refusals.codigo_reserva);
    const second = (await turnOn(page)).body as unknown as { uri: string };
    expect(second.uri).not.toBe(first.uri);
    expect((await confirm(page, appCode(first.uri))).body.erro).toEqual(refusals.codigo_do_aplicativo);
    expect((await confirm(page, appCode(second.uri))).status).toBe(200);
  });

  it("uses each reserve code once", async () => {
    const { reserves } = await configured();
    const [one = "", other = ""] = reserves;
    const page = nexaBrowser();
    await enter(page, nexa.email, PASSWORD);
    expect((await reserve(page, "exemp-lo999")).body.erro).toEqual(refusals.codigo_reserva);
    expect((await reserve(page, ` ${one} `)).status).toBe(200);
    const again = nexaBrowser();
    await enter(again, nexa.email, PASSWORD);
    expect((await reserve(again, one)).body.erro).toEqual(refusals.codigo_reserva);
    expect((await reserve(again, other)).status).toBe(200);
  });

  it("closes after 5 wrong codes, even for the right one, and from another browser", async () => {
    const { uri } = await configured();
    const page = nexaBrowser();
    await enter(page, nexa.email, PASSWORD);
    const code = appCode(uri, 1);
    // Far from any code near this time.
    const wrong = [appCode(uri, 50), appCode(uri, 51), appCode(uri, 52), appCode(uri, 53), appCode(uri, 54)];
    for (const guess of wrong) expect((await confirm(page, guess === code ? otherThan(code) : guess)).body.erro).toEqual(refusals.codigo_do_aplicativo);
    const other = nexaBrowser();
    await enter(other, nexa.email, PASSWORD);
    for (const each of [page, other]) expect((await confirm(each, code)).body.erro).toEqual(refusals.tentativas);
  });

  it("has 10 minutes between the password and the code, only after the password, and once", async () => {
    expect((await confirm(nexaBrowser(), "000000")).status).toBe(401);
    const { page: done, uri } = await configured();
    expect((await confirm(done, appCode(uri, 1))).status).toBe(401);

    const page = nexaBrowser();
    await enter(page, nexa.email, PASSWORD);
    await owner`update verification set "expiresAt" = "expiresAt" - interval '10 minutes' where conta_id = ${nexa.conta}`;
    expect((await confirm(page, appCode(uri, 1))).status).toBe(401);
  });

  it("ends the sessions from before it was marked: none of them passed the second factor", async () => {
    const person = await makePerson(await makeArena());
    const old = await signedIn(person.email);
    await owner`update "user" set admin_nexa = true, "twoFactorEnabled" = true where id = ${person.conta}`;
    const change = { email: `${person.conta}@outro.example`, codigo: "000000", senha: PASSWORD };
    // Neither where it was opened, from the next request on, nor at the panel.
    for (const page of [old, copyOf(old, nexaBrowser())]) {
      expect((await page.call("GET /eu")).status).toBe(401);
      expect((await page.call("PUT /eu/email", { body: change })).status).toBe(401);
    }
    expect(await visitNexa(copyOf(old, nexaBrowser()))).toBe(401);

    await owner`update "user" set "twoFactorEnabled" = false where id = ${person.conta}`;
    const page = nexaBrowser();
    await enter(page, person.email, PASSWORD);
    const { body } = await turnOn(page);
    expect((await confirm(page, appCode(String(body.uri)))).status).toBe(200);
    expect(await visitNexa(page)).toBe(200);
    expect((await page.call("GET /eu")).status).toBe(200);
  });

  it("needs the second factor to be on, however short the session is", async () => {
    const { page } = await configured();
    expect(await visitNexa(page)).toBe(200);
    await owner`update "user" set "twoFactorEnabled" = false where id = ${nexa.conta}`;
    expect(await visitNexa(page)).toBe(401);
    expect((await page.call("GET /eu")).status).toBe(401);
  });

  it("is told when its second factor is turned on, and not when it only signs in with it", async () => {
    const { uri } = await configured();
    expect(mailTo(nexa.email)).toMatchObject([{ subject: "Mudança na sua conta da Nexa", text: expect.stringContaining("segundo fator") }]);
    const later = nexaBrowser();
    await enter(later, nexa.email, PASSWORD);
    expect((await confirm(later, appCode(uri, 1))).status).toBe(200);
    expect(mailTo(nexa.email)).toHaveLength(1);
  });

  it("does not exist for anyone else: a normal session is not one that owes a second factor", async () => {
    const page = await signedIn((await makePerson(await makeArena())).email);
    for (const each of [page, copyOf(page, nexaBrowser())]) expect((await turnOn(each)).status).toBe(401);
  });
});
