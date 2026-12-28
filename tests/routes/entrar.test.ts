import crypto, { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusals } from "@/contracts/acesso";
import { makeAccount, makeArena, makeLink, makePerson as makeRecord, owner, somePhone } from "../db/fixtures";
import { browser, env, type Reply } from "./client";
import { ageSessions, type Arena, emailOf, enter, makePerson, PASSWORD, type Person, sessionsOf, setPassword, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

let arena: Arena;
let person: Person;
beforeEach(async () => {
  arena = await makeArena();
  person = await makePerson(arena);
});
afterEach(() => void vi.restoreAllMocks());

/** The body, the status and every header: whatever could tell two answers apart. */
const seen = ({ status, body, headers }: Reply) => ({ status, body, headers: [...headers] });

const waitingForLock = async () =>
  (await owner`select from pg_stat_activity where wait_event_type = 'Lock' and query like '%for no key update%' and datname = current_database()`).length;

describe("signing in", () => {
  it("with the e-mail opens every active access, in a cookie only this address reads, for 30 days", async () => {
    const other = await makeArena();
    await makeLink(other, await makeRecord(other), person.conta, "professor");
    const { status, body, cookies } = await enter(browser(), ` ${person.email.toUpperCase()} `, PASSWORD);
    expect(status).toBe(200);
    const arenaView = { nome: "Arena de Teste" };
    expect(body).toMatchObject({ passo: "pronto", provisoria_gerada_em: null });
    expect(body.vinculos).toHaveLength(2);
    expect(body.vinculos).toEqual(
      expect.arrayContaining([
        { arena: { slug: arena.slug, ...arenaView }, papel: "aluno" },
        { arena: { slug: other.slug, ...arenaView }, papel: "professor" },
      ]),
    );
    const cookie = cookies.find((line) => line.startsWith("__Host-nx_sessao=")) ?? "";
    for (const attribute of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax"]) expect(cookie.split("; ")).toContain(attribute);
    expect(cookie).not.toMatch(/domain/i);
    const [session] = await sessionsOf(person.conta);
    expect((session?.expiresAt.getTime() ?? 0) - Date.now()).toBeCloseTo(30 * 24 * 3_600_000, -5);
    expect(await owner`select evento from registros_acesso where conta_id = ${person.conta}`).toMatchObject([{ evento: "entrada" }]);
  });

  it("with the phone works at the address of the arena", async () => {
    const { status, body } = await enter(browser(), person.telefone.replace("+55", ""), PASSWORD, arena.slug);
    expect({ status, vinculos: body.vinculos }).toMatchObject({ status: 200, vinculos: [{ papel: "aluno" }] });
  });

  it("answers 404 for an arena that does not exist, and shows the name of one that does", async () => {
    expect((await enter(browser(), person.email, PASSWORD, "nao-existe")).body.erro).toEqual(refusals.arena);
    expect((await browser().call("GET /:arena/publico", { params: { arena: "nao-existe" } })).body.erro).toEqual(refusals.arena);
    expect((await browser().call("GET /:arena/publico", { params: { arena: arena.slug } })).body).toEqual({ arena: { slug: arena.slug, nome: "Arena de Teste" } });
  });

  it("without any active access: opens at /entrar, so that the person can accept an invite", async () => {
    const conta = await makeAccount("com e-mail");
    await setPassword(conta);
    const page = browser();
    const { status, body } = await enter(page, await emailOf(conta), PASSWORD);
    expect({ status, body }).toEqual({ status: 200, body: { passo: "pronto", vinculos: [], provisoria_gerada_em: null } });
    expect((await page.call("GET /eu/vinculos")).body).toEqual({ vinculos: [] });
  });

  it("without active access in that arena: 403 only after the right password, with no cookie and no session", async () => {
    const other = await makeArena();
    const right = await enter(browser(), person.email, PASSWORD, other.slug);
    expect(right).toMatchObject({ status: 403, body: { erro: refusals.sem_vinculo }, cookies: [] });
    expect(await sessionsOf(person.conta)).toHaveLength(0);
    expect((await enter(browser(), person.email, "errada", other.slug)).body.erro).toEqual(refusals.credencial_na_arena);
  });

  it("does not leave a session behind a password that changed at the same moment", async () => {
    let attempt: ReturnType<typeof enter> | undefined;
    await owner.begin(async (tx) => {
      await tx`select from "user" where id = ${person.conta} for no key update`;
      attempt = enter(browser(), person.email, PASSWORD);
      await expect.poll(waitingForLock, { timeout: 20_000 }).toBeGreaterThan(0);
      await tx`update account set password = 'another' where "userId" = ${person.conta}`;
      await tx`delete from session where "userId" = ${person.conta}`;
    });
    expect((await attempt)?.body.erro).toEqual(refusals.credencial);
    expect(await sessionsOf(person.conta)).toHaveLength(0);
  });
});

describe("what a wrong answer tells", () => {
  it("nothing: wrong password and no account cost one hash, count one error and look the same", async () => {
    const scrypt = vi.spyOn(crypto, "scrypt");
    const noEmail = await makePerson(arena, "aluno", "sem e-mail");
    const cases: [login: string, slug?: string][] = [
      [person.email],
      [`${randomUUID()}@exemplo.example`],
      // Test 8: a phone at /entrar, and the address of who has no e-mail, are wrong like any other.
      [person.telefone],
      [noEmail.email],
      ["não é nada"],
    ];
    const inArena: typeof cases = [[person.email], [`${randomUUID()}@exemplo.example`], [person.telefone], [somePhone()], [noEmail.email], ["x"]].map(([login = ""]) => [login, arena.slug]);
    for (const [group, refusal] of [[cases, refusals.credencial], [inArena, refusals.credencial_na_arena]] as const) {
      const answers = [];
      for (const [login, slug] of group) {
        scrypt.mockClear();
        const page = browser();
        answers.push(seen(await enter(page, login, "senha errada", slug)));
        expect(scrypt).toHaveBeenCalledOnce();
        expect(scrypt.mock.calls[0]?.[3]).toEqual({ N: 16384, r: 8, p: 5 });
      }
      expect(answers[0]).toMatchObject({ status: 401, body: { erro: refusal } });
      for (const answer of answers) expect(answer).toEqual(answers[0]);
    }
  });

  it("the phone and the invented address stay refused with the right password", async () => {
    const noEmail = await makePerson(arena, "aluno", "sem e-mail");
    for (const [login, slug] of [[noEmail.telefone], [noEmail.email], [noEmail.email, arena.slug]] as const) {
      expect((await enter(browser(), login, PASSWORD, slug)).status).toBe(401);
    }
    // The e-mail that nobody confirmed is not one to sign in with either.
    await owner`update "user" set email = ${`${noEmail.conta}@exemplo.example`} where id = ${noEmail.conta}`;
    expect((await enter(browser(), `${noEmail.conta}@exemplo.example`, PASSWORD)).status).toBe(401);
  });

  it("answers the same when the password was never set", async () => {
    await owner`update account set password = null where "userId" = ${person.conta}`;
    expect((await enter(browser(), person.email, PASSWORD)).body.erro).toEqual(refusals.credencial);
  });
});

describe("leaving", () => {
  it("erases the session, so the same cookie stops at the next request", async () => {
    const page = await signedIn(person.email);
    const copy = new Map(page.jar);
    expect((await page.call("GET /eu")).body).toEqual({ email: person.email, telefones: [{ arena: { slug: arena.slug, nome: "Arena de Teste" }, telefone: `(••) •••••-${person.telefone.slice(-4)}` }] });
    expect((await page.call("POST /sair")).body).toEqual({ ok: true });
    expect(page.jar.size).toBe(0);
    expect(await sessionsOf(person.conta)).toHaveLength(0);
    for (const [name, value] of copy) page.jar.set(name, value);
    expect((await page.call("GET /eu")).status).toBe(401);
    // Again, and without ever coming in: the same answer.
    expect((await page.call("POST /sair")).status).toBe(200);
    expect((await browser().call("POST /sair")).status).toBe(200);
  });
});

describe("a session", () => {
  it("ends after 30 days, and using it does not change that", async () => {
    const page = await signedIn(person.email);
    await ageSessions(person.conta, 29);
    const [before] = await sessionsOf(person.conta);
    expect((await page.call("GET /eu")).cookies).toEqual([]);
    expect(await sessionsOf(person.conta)).toEqual([before]);
    await ageSessions(person.conta, 1);
    expect((await page.call("GET /eu")).status).toBe(401);
  });

  it("is refused with another signature, and with the token that is in the database", async () => {
    const page = await signedIn(person.email);
    const [session] = await sessionsOf(person.conta);
    const [value = ""] = page.jar.values();
    for (const forged of [session?.token ?? "", `${value.slice(0, -6)}AAAA%3D`, ""]) {
      page.jar.set("__Host-nx_sessao", forged);
      expect((await page.call("GET /eu")).status).toBe(401);
    }
  });
});

describe("a missing secret closes the door", () => {
  it.each([
    ["BETTER_AUTH_SECRET", undefined],
    ["BETTER_AUTH_SECRET", ""],
    ["CHAVE_HASH_V1", undefined],
    ["CHAVE_HASH_V1", ""],
  ] as const)("%s: %j", async (name, value) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const without = { [name]: value } as Partial<typeof env>;
    const { status, cookies } = await browser().call("POST /entrar", { body: { login: person.email, senha: PASSWORD }, env: without });
    expect({ status, cookies }).toEqual({ status: 500, cookies: [] });
    expect(await sessionsOf(person.conta)).toHaveLength(0);
  });

  it.each([undefined, ""])("a session cannot be read without the key that signs it: %j", async (value) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const page = await signedIn(person.email);
    expect((await page.call("GET /eu", { env: { BETTER_AUTH_SECRET: value } as Partial<typeof env> })).status).toBe(500);
  });
});
