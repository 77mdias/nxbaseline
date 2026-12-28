import crypto, { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusals } from "@/contracts/acesso";
import { readApi } from "@/lib/api";
import { api } from "@/server/api";
import { listRoutes } from "@/server/api/access";
import type { Env } from "@/server/env";
import { makeArena, owner } from "../db/fixtures";
import { type Browser, browser, env, HOST, NEXA_HOST, nexaBrowser, type Reply } from "./client";
import { codeFor, mailTo } from "./mail";
import { appCode, type Arena, copyOf, enter, makeNexa, makePerson, nexaSignedIn, OTHER_PASSWORD, PASSWORD, type Person, sessionsOf, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

// What a screen has around it in the Worker.
const incoming = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => incoming.headers }));
vi.mock("cloudflare:workers", async () => ({ env: (await import("./client")).env }));

/* A-09: the app and the panel of Nexa are one Worker at two addresses, and nothing of one is good at the other. */

let arena: Arena;
let person: Person;
let nexa: Awaited<ReturnType<typeof makeNexa>>;
beforeEach(async () => {
  arena = await makeArena();
  [person, nexa] = await Promise.all([makePerson(arena, "gestor"), makeNexa()]);
});
afterEach(() => void vi.restoreAllMocks());

/** The real list, so that a new route is already in the test. */
const routes = listRoutes(api).filter(({ path }) => path.startsWith("/api/v1/"));
const nameOf = ({ method, path }: { method: string; path: string }) => `${method} ${path.replace("/api/v1", "")}`;
const isOfAccount = (route: string) => /^\w+ \/(entrar|sair|senha|2fa|eu)(\/|$)/.test(route);

const context = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

/** Straight to the API: at the wrong address no route answers what its contract says. */
async function visit(host: string, route: string, { page, settings = {} }: { page?: Browser; settings?: Partial<Env> } = {}) {
  const [method = "", path = ""] = route.split(" ");
  const headers = new Headers({ Origin: host, "Content-Type": "application/json" });
  if (page) headers.set("Cookie", [...page.jar].map(([name, value]) => `${name}=${value}`).join("; "));
  const url = `${host}/api/v1${path.replace(":arena", arena.slug).replace(/:\w+/g, person.pessoa)}`;
  const response = await api.request(url, { method, headers, ...(method === "GET" ? {} : { body: "{}" }) }, { ...env, ...settings }, context);
  const body = (await response.json()) as Reply["body"];
  return { status: response.status, body, cookies: response.headers.getSetCookie() };
}
const NOTHING_HERE = { status: 404, body: { erro: { codigo: "nao_encontrado", mensagem: "Não encontrado." } }, cookies: [] };

describe("every route answers only at its address", () => {
  it("covers both sides", () => {
    const names = routes.map(nameOf);
    expect(names).toEqual(expect.arrayContaining(["GET /nexa/arenas", "POST /nexa/arenas", "PATCH /nexa/arenas/:id", "POST /nexa/contas/trocar-email", "POST /:arena/gestor/equipe", "POST /entrar"]));
  });

  it.each(routes.map(nameOf))("%s", async (route) => {
    const inPanel = route.includes(" /nexa/");
    const answers = async (host: string) => JSON.stringify(await visit(host, route)) !== JSON.stringify(NOTHING_HERE);
    expect({ app: await answers(HOST), nexa: await answers(NEXA_HOST) }).toEqual({ app: !inPanel, nexa: inPanel || isOfAccount(route) });
  });
});

describe("any other address", () => {
  const strange = ["https://outro.example", "http://nxbaseline.example", `${HOST}:8443`, `${HOST}.outro.example`, "https://nexa.nxbaseline.example", "http://localhost"];

  it("is refused on every route, and never taken for the app", async () => {
    const page = await signedIn(person.email);
    for (const host of strange) for (const route of routes.map(nameOf)) expect(await visit(host, route, { page })).toEqual(NOTHING_HERE);
  });

  it.each([
    ["the app", { APP_URL: undefined }],
    ["the panel", { NEXA_URL: undefined }],
    ["both, empty", { APP_URL: "", NEXA_URL: "" }],
    ["both, as the same", { NEXA_URL: HOST }],
  ])("is every address while the setting is missing: %s", async (_case, settings) => {
    for (const host of [HOST, NEXA_HOST]) expect(await visit(host, "GET /eu", { settings: settings as Partial<Env> })).toEqual(NOTHING_HERE);
  });

  it("still tells whether the Worker and the database are up", async () => {
    for (const path of ["/api/vivo", "/api/saude"]) {
      expect((await api.request(`${strange[0]}${path}`, {}, { DB_APP: env.DB_APP, DB_AUTH: env.DB_AUTH })).status).toBe(200);
      expect((await api.request(`${strange[0]}${path}`, { method: "POST", headers: { Origin: strange[0] ?? "" } }, env)).status).toBe(404);
    }
  });
});

describe("the same cookie, copied to the other address", () => {
  const ofAccount = routes.map(nameOf).filter((route) => /^\w+ \/eu(\/|$)/.test(route));

  it("of the app is refused at the panel, on every route that asks for a session", async () => {
    const page = await signedIn(person.email);
    const inPanel = routes.map(nameOf).filter((route) => route.includes(" /nexa/"));
    for (const route of [...ofAccount, ...inPanel]) expect(await visit(NEXA_HOST, route, { page })).toMatchObject({ status: 401, body: { erro: { codigo: "sem_sessao" } } });
    expect((await page.call("GET /eu")).status).toBe(200);
  });

  it("of the panel is refused in the app, on every route that asks for a session", async () => {
    const { page } = await nexaSignedIn(nexa);
    for (const route of ofAccount) expect(await visit(HOST, route, { page })).toMatchObject({ status: 401, body: { erro: { codigo: "sem_sessao" } } });
    expect(await visit(HOST, "GET /:arena/gestor/equipe", { page })).toMatchObject({ status: 401 });
    expect((await page.call("GET /nexa/arenas")).status).toBe(200);
  });

  it("does not end the session that it came from", async () => {
    const [app, { page: panel }] = [await signedIn(person.email), await nexaSignedIn(nexa)];
    expect((await copyOf(app, nexaBrowser()).call("POST /sair")).body).toEqual({ ok: true });
    expect((await copyOf(panel, browser()).call("POST /sair")).body).toEqual({ ok: true });
    expect([(await app.call("GET /eu")).status, (await panel.call("GET /eu")).status]).toEqual([200, 200]);
  });

  it("between the password and the second factor is not good in the app", async () => {
    const { uri } = await nexaSignedIn(nexa);
    const page = nexaBrowser();
    await enter(page, nexa.email, PASSWORD);
    const confirm = (from: Browser) => from.call("POST /2fa", { body: { acao: "confirmar", codigo: appCode(uri, 1) } });
    expect((await confirm(copyOf(page, browser()))).status).toBe(401);
    expect((await confirm(page)).status).toBe(200);
  });

  it("stops in the app at the next request once the account is marked as one of Nexa", async () => {
    const page = await signedIn(person.email);
    expect((await page.call("GET /eu")).status).toBe(200);
    await owner`update "user" set admin_nexa = true where id = ${person.conta}`;
    expect((await page.call("GET /eu")).status).toBe(401);
    expect((await page.call("GET /:arena/gestor/equipe", { params: { arena: arena.slug } })).status).toBe(401);
  });
});

async function read(host: string, page: Browser, path: `/api/${string}`): Promise<number> {
  incoming.headers = new Headers({ Host: host, Cookie: [...page.jar].map(([name, value]) => `${name}=${value}`).join("; ") });
  return (await readApi(path)).status;
}

describe("a screen that reads the API", () => {
  it("does it at the address it was opened at, whatever the scheme of that one is", async () => {
    const [app, { page: panel }] = [await signedIn(person.email), await nexaSignedIn(nexa)];
    const [appHost, nexaHost] = [new URL(HOST).host, new URL(NEXA_HOST).host];
    expect(await read(nexaHost, panel, "/api/v1/nexa/arenas")).toBe(200);
    expect(await read(appHost, app, "/api/v1/eu")).toBe(200);
    expect(await read(nexaHost, app, "/api/v1/nexa/arenas")).toBe(401);
    expect(await read(appHost, panel, "/api/v1/nexa/arenas")).toBe(404);
    expect(await read("outro.example", app, "/api/v1/eu")).toBe(404);
  });
});

/** Whatever could tell two answers apart. */
const seen = ({ status, body, headers }: Reply) => ({ status, body, headers: [...headers] });

const waitingForLock = async () =>
  (await owner`select from pg_stat_activity where wait_event_type = 'Lock' and query like '%for no key update%' and datname = current_database()`).length;
const ask = async (page: Browser, email: string) => seen(await page.call("POST /senha/codigo", { body: { email } }));

describe("signing in at the wrong address", () => {
  it.each([
    ["an account of an arena at the panel", nexaBrowser, () => person.email],
    ["an account of Nexa in the app", browser, () => nexa.email],
  ])("%s: the right password is like a wrong one, and like no account", async (_case, open, login) => {
    const scrypt = vi.spyOn(crypto, "scrypt");
    const answers = [];
    for (const [typed, senha] of [[login(), PASSWORD], [login(), "senha errada"], [`${randomUUID()}@exemplo.example`, PASSWORD]] as const) {
      scrypt.mockClear();
      answers.push(seen(await enter(open(), typed, senha)));
      expect(scrypt).toHaveBeenCalledOnce();
    }
    expect(answers[0]).toMatchObject({ status: 401, body: { erro: refusals.credencial } });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    // It counts as an error like any other: with these two, three more close it.
    for (let time = 0; time < 3; time++) expect((await enter(open(), login(), PASSWORD)).status).toBe(401);
    expect((await enter(open(), login(), PASSWORD)).body.erro).toEqual(refusals.tentativas);
  });

  it("refuses an account that is marked while its password is being checked", async () => {
    let attempt: ReturnType<typeof enter> | undefined;
    await owner.begin(async (tx) => {
      await tx`update "user" set admin_nexa = true where id = ${person.conta}`;
      attempt = enter(browser(), person.email, PASSWORD);
      await expect.poll(waitingForLock, { timeout: 20_000 }).toBe(1);
    });
    expect(await attempt).toMatchObject({ status: 401, body: { erro: refusals.credencial }, cookies: [] });
    expect(await sessionsOf(person.conta)).toHaveLength(0);
  });
});

describe("recovering a password at the wrong address", () => {
  it.each([
    ["an account of an arena at the panel", nexaBrowser, browser, () => person.email],
    ["an account of Nexa in the app", browser, nexaBrowser, () => nexa.email],
  ])("%s: same answer, and no code goes out", async (_case, wrong, right, login) => {
    const answers = [await ask(wrong(), login()), await ask(wrong(), `${randomUUID()}@exemplo.example`)];
    expect(answers[0]).toMatchObject({ status: 200, body: { ok: true } });
    expect(answers[1]).toEqual(answers[0]);
    expect(mailTo(login())).toEqual([]);

    // The code that goes out at the right one is only good there.
    expect(await ask(right(), login())).toEqual(answers[0]);
    const change = (page: Browser) => page.call("POST /senha/nova", { body: { como: "codigo", email: login(), codigo: codeFor(login()), senha: OTHER_PASSWORD } });
    expect(await change(wrong())).toMatchObject({ status: 400, body: { erro: refusals.codigo }, cookies: [] });
    expect((await change(right())).status).toBe(200);
  });
});
