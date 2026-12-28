import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { refusals } from "@/contracts/acesso";
import { requireRole } from "@/server/api/access";
import type { ApiEnv } from "@/server/env";
import { makeArena, only, owner } from "../db/fixtures";
import { browser, type Browser, env, HOST } from "./client";
import { otherThan } from "./mail";
import { enter, makeNexa, makePerson, PASSWORD, sessionsOf, signedIn } from "./people";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** What an authenticator app shows (RFC 6238), from the key in the QR code. `step` is 1 for the next code. */
function appCode(uri: string, step = 0): string {
  const secret = new URL(uri).searchParams.get("secret") ?? "";
  const bits = [...secret.replace(/=+$/, "")].map((letter) => BASE32.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** A route of the panel, which has none yet. */
const panel = new Hono<ApiEnv>().get("/nexa", requireRole("nexa"), (c) => c.json({}));
const visitNexa = async (page: Browser) =>
  (await panel.request(`${HOST}/nexa`, { headers: { Cookie: [...page.jar].map(([name, value]) => `${name}=${value}`).join("; ") } }, env)).status;

let nexa: Awaited<ReturnType<typeof makeNexa>>;
beforeEach(async () => {
  nexa = await makeNexa();
});

const turnOn = (page: Browser, senha = PASSWORD) => page.call("POST /2fa", { body: { acao: "ligar", senha } });
const confirm = (page: Browser, codigo: string) => page.call("POST /2fa", { body: { acao: "confirmar", codigo } });
const reserve = (page: Browser, codigo_reserva: string) => page.call("POST /2fa", { body: { acao: "usar_reserva", codigo_reserva } });

/** Signs in for the first time, up to the end. */
async function configured() {
  const page = browser();
  await enter(page, nexa.email, PASSWORD);
  const { body } = await turnOn(page);
  const { uri, codigos_reserva: reserves } = body as unknown as { uri: string; codigos_reserva: string[] };
  expect((await confirm(page, appCode(uri))).status).toBe(200);
  return { page, uri, reserves };
}

describe("a Nexa account", () => {
  it("gets no session with the password alone, even without any access to an arena", async () => {
    const page = browser();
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

    const later = browser();
    expect((await enter(later, nexa.email, PASSWORD)).body).toEqual({ passo: "segundo_fator", configurado: true });
    expect((await confirm(later, appCode(uri, 1))).body).toEqual({ passo: "pronto", vinculos: [], provisoria_gerada_em: null });
    // Coming in somewhere else does not end the first one.
    expect((await page.call("GET /eu")).status).toBe(200);
    expect(await sessionsOf(nexa.conta)).toHaveLength(2);
  });

  it("does not take the same code twice", async () => {
    const { uri } = await configured();
    const code = appCode(uri, 1);
    const [first, second] = [browser(), browser()];
    for (const page of [first, second]) await enter(page, nexa.email, PASSWORD);
    expect((await confirm(first, code)).status).toBe(200);
    expect((await confirm(second, code)).body.erro).toEqual(refusals.codigo);
  });

  it("asks for the password again to turn it on, and never turns on another one over it", async () => {
    const page = browser();
    await enter(page, nexa.email, PASSWORD);
    expect((await turnOn(page, "não é a senha")).body.erro).toEqual(refusals.senha_do_gestor);
    await configured();
    const again = browser();
    await enter(again, nexa.email, PASSWORD);
    expect((await turnOn(again)).body.erro).toEqual(refusals.segundo_fator_ligado);
  });

  it("starts over with another key while it was not confirmed, and no reserve code works before that", async () => {
    const page = browser();
    await enter(page, nexa.email, PASSWORD);
    const first = (await turnOn(page)).body as unknown as { uri: string; codigos_reserva: string[] };
    expect((await reserve(page, first.codigos_reserva[0] ?? "")).body.erro).toEqual(refusals.codigo_reserva);
    const second = (await turnOn(page)).body as unknown as { uri: string };
    expect(second.uri).not.toBe(first.uri);
    expect((await confirm(page, appCode(first.uri))).body.erro).toEqual(refusals.codigo);
    expect((await confirm(page, appCode(second.uri))).status).toBe(200);
  });

  it("uses each reserve code once", async () => {
    const { reserves } = await configured();
    const [one = "", other = ""] = reserves;
    const page = browser();
    await enter(page, nexa.email, PASSWORD);
    expect((await reserve(page, "exemp-lo999")).body.erro).toEqual(refusals.codigo_reserva);
    expect((await reserve(page, ` ${one} `)).status).toBe(200);
    const again = browser();
    await enter(again, nexa.email, PASSWORD);
    expect((await reserve(again, one)).body.erro).toEqual(refusals.codigo_reserva);
    expect((await reserve(again, other)).status).toBe(200);
  });

  it("closes after 5 wrong codes, even for the right one, and from another browser", async () => {
    const { uri } = await configured();
    const page = browser();
    await enter(page, nexa.email, PASSWORD);
    const code = appCode(uri, 1);
    // Far from any code near this time.
    const wrong = [appCode(uri, 50), appCode(uri, 51), appCode(uri, 52), appCode(uri, 53), appCode(uri, 54)];
    for (const guess of wrong) expect((await confirm(page, guess === code ? otherThan(code) : guess)).status).toBe(400);
    const other = browser();
    await enter(other, nexa.email, PASSWORD);
    for (const each of [page, other]) expect((await confirm(each, code)).body.erro).toEqual(refusals.tentativas);
  });

  it("has 10 minutes between the password and the code, only after the password, and once", async () => {
    expect((await confirm(browser(), "000000")).status).toBe(401);
    const { page: done, uri } = await configured();
    expect((await confirm(done, appCode(uri, 1))).status).toBe(401);

    const page = browser();
    await enter(page, nexa.email, PASSWORD);
    await owner`update verification set "expiresAt" = "expiresAt" - interval '10 minutes' where conta_id = ${nexa.conta}`;
    expect((await confirm(page, appCode(uri, 1))).status).toBe(401);
  });

  it("ends the sessions from before it was marked: none of them passed the second factor", async () => {
    const person = await makePerson(await makeArena());
    const old = await signedIn(person.email);
    await owner`update "user" set admin_nexa = true, "twoFactorEnabled" = true where id = ${person.conta}`;
    expect(await visitNexa(old)).toBe(401);
    expect((await old.call("GET /eu")).status).toBe(401);
    const change = { email: `${person.conta}@outro.example`, codigo: "000000", senha: PASSWORD };
    expect((await old.call("PUT /eu/email", { body: change })).status).toBe(401);

    await owner`update "user" set "twoFactorEnabled" = false where id = ${person.conta}`;
    const page = browser();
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

  it("is marked by the command in the README, which also ends its sessions", async () => {
    const person = await makePerson(await makeArena());
    const other = await makePerson(await makeArena());
    await Promise.all([signedIn(person.email), signedIn(other.email)]);
    const command = /```sql\n([^`]*admin_nexa[^`]*)```/.exec(readFileSync("README.md", "utf8"))?.[1] ?? "";
    await owner.unsafe(command.replace("'…'", `'${person.email}'`));
    expect(await owner`select email from "user" where admin_nexa and email in (${person.email}, ${other.email})`).toEqual([{ email: person.email }]);
    expect([await sessionsOf(person.conta), await sessionsOf(other.conta)].map(({ length }) => length)).toEqual([0, 1]);
  });

  it("does not exist for anyone else: a normal session is not one that owes a second factor", async () => {
    const page = await signedIn((await makePerson(await makeArena())).email);
    expect((await turnOn(page)).status).toBe(401);
  });
});
