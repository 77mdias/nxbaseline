import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asAuth, hyperdrive } from "../db/connection";
import { hashOf, makeArena, makePerson as makeRecord, only, owner, somePhone } from "../db/fixtures";
import { createCode } from "@/server/auth/codes";
import { type Browser, browser, env } from "./client";
import { codeFor } from "./mail";
import { type Arena, makePerson, makeToken, OTHER_PASSWORD, PASSWORD, PASSWORD_HASH, type Person, sessionsOf, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

/* The proof of tests/db/accept.test.ts again, now by the route: whatever write fails, accepting an invite leaves nothing. */

let arena: Arena;
let pessoa: string;
let token: string;
beforeEach(async () => {
  arena = await makeArena();
  pessoa = await makeRecord(arena, somePhone());
  token = await makeToken(arena, pessoa);
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => void vi.restoreAllMocks());

const ask = (page: Browser, body: object) => page.call("POST /:arena/convites/:token/codigo", { params: { arena: arena.slug, token }, body });
const accept = (page: Browser, body: object, write = "") =>
  page.call("POST /:arena/convites/:token", { params: { arena: arena.slug, token }, body, env: { DB_AUTH: hyperdrive("nx_auth", { "teste.falhar": write }) } as Partial<typeof env> });

async function inArena() {
  const [found] = await owner`
    select (select count(*)::int from vinculos where pessoa_id = ${pessoa}) as vinculos, (select count(*)::int from aceites where quem_id = ${pessoa}) as aceites,
      (select count(*)::int from logins_telefone where pessoa_id = ${pessoa}) as telefones, (select count(*)::int from auditoria where quem_id = ${pessoa}) as auditoria,
      (select count(*)::int from convites where token_hash = ${hashOf(token)} and aceito_em is null) as abertos`;
  return found;
}
const NOTHING = { vinculos: 0, aceites: 0, telefones: 0, auditoria: 0, abertos: 1 };
const LINK_WRITES = ["logins_telefone:INSERT", "vinculos:INSERT", "aceites:INSERT", "auditoria:INSERT", "convites:UPDATE", "registros_acesso:INSERT", "session:INSERT", "commit"];

describe("with an account that already existed", () => {
  let known: Person;
  let page: Browser;
  let elsewhere: Browser;
  beforeEach(async () => {
    known = await makePerson(await makeArena());
    [page, elsewhere] = await Promise.all([signedIn(known.email), signedIn(known.email)]);
    await asAuth({}, (tx) => createCode(tx, env, ["recuperar", known.email], known.conta));
    await ask(page, {});
  });

  // `vinculos` has no term to accept here: whoever has an account already did.
  it.each(["verification:DELETE", "account:UPDATE", "user:UPDATE", "session:DELETE", ...LINK_WRITES.filter((write) => write !== "aceites:INSERT")])("a failure at %s", async (write) => {
    const body = { como: "conta", codigo: codeFor(known.email), senha: OTHER_PASSWORD };
    const sessions = await sessionsOf(known.conta);
    const { status, cookies } = await accept(page, body, write);
    expect({ status, cookies }).toEqual({ status: 500, cookies: [] });
    expect(only(await owner`select password from account where "userId" = ${known.conta}`)).toEqual({ password: PASSWORD_HASH });
    expect(await sessionsOf(known.conta)).toEqual(sessions);
    expect((await elsewhere.call("GET /eu")).status).toBe(200);
    expect(await owner`select from verification where conta_id = ${known.conta}`).toHaveLength(2);
    expect(await inArena()).toEqual(NOTHING);

    expect((await accept(page, body)).status).toBe(200);
    expect((await elsewhere.call("GET /eu")).status).toBe(401);
    expect(await owner`select from verification where conta_id = ${known.conta}`).toHaveLength(0);
  });
});

describe("with a new account", () => {
  it.each(["verification:DELETE", "user:INSERT", "account:INSERT", ...LINK_WRITES])("a failure at %s", async (write) => {
    const email = `${randomUUID()}@exemplo.example`;
    const page = browser();
    await ask(page, { email });
    const body = { como: "email", email, codigo: codeFor(email), senha: PASSWORD, termos: true };
    const { status, cookies } = await accept(page, body, write);
    expect({ status, cookies }).toEqual({ status: 500, cookies: [] });
    expect(await owner`select from "user" where email = ${email}`).toHaveLength(0);
    expect(await inArena()).toEqual(NOTHING);
    expect((await accept(page, body)).status).toBe(200);
  });
});
