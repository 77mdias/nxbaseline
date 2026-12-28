import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AccessRoute, accessRoutes } from "@/contracts/acesso";
import { api } from "@/server/api";
import { listRoutes } from "@/server/api/access";
import { makeArena } from "../db/fixtures";
import { env, HOST, nexaBrowser } from "./client";
import { codeFor, mail, mailTo } from "./mail";
import { browser } from "./client";
import { type Arena, enter, makePerson, OTHER_PASSWORD, PASSWORD, type Person, sessionsOf, signedIn } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

let arena: Arena;
let person: Person;
beforeEach(async () => {
  arena = await makeArena();
  person = await makePerson(arena);
});
afterEach(() => void vi.restoreAllMocks());

/** The real list, so that a new route is already in the test. */
const built = new Set(listRoutes(api).map(({ method, path }) => `${method} ${path.replace("/api/v1", "")}`));
const writes = (Object.keys(accessRoutes) as AccessRoute[]).filter((route) => built.has(route) && !route.startsWith("GET"));

describe("a write", () => {
  it("covers the routes of access", () => expect(writes).toEqual(expect.arrayContaining(["POST /entrar", "POST /sair", "POST /senha/codigo", "POST /senha/nova", "POST /2fa", "POST /eu/email/codigo", "PUT /eu/email", "POST /:arena/convites/:token/codigo", "POST /:arena/convites/:token", "POST /:arena/gestor/pessoas/:id/convite", "POST /:arena/gestor/pessoas/:id/senha-provisoria", "POST /:arena/gestor/equipe", "DELETE /:arena/gestor/equipe/:pessoa_id", "POST /nexa/arenas", "PATCH /nexa/arenas/:id", "POST /nexa/contas/trocar-email"])));

  it.each(writes)("%s is refused from another project of the same domain and without origin, cookie or not", async (route) => {
    const page = await signedIn(person.email);
    const body = { login: person.email, email: person.email, senha: PASSWORD, senha_atual: PASSWORD, como: "codigo", codigo: "000000", acao: "ligar" };
    const params = { arena: arena.slug, token: "token", id: person.pessoa, pessoa_id: person.pessoa };
    for (const visitor of [page, browser()]) {
      for (const origin of ["https://outro.example", "http://nxbaseline.example", "null", null]) {
        const { status, body: answer, cookies } = await visitor.call(route, { body, params, origin });
        expect({ status, codigo: answer.erro?.codigo, cookies }).toEqual({ status: 403, codigo: "sem_permissao", cookies: [] });
      }
    }
    expect(await sessionsOf(person.conta)).toHaveLength(1);
    expect((await page.call("GET /eu")).status).toBe(200);
    expect(mail).not.toHaveBeenCalled();
  });
});

describe("a write at the panel of Nexa", () => {
  it.each(writes)("%s is refused from the app, and from nowhere", async (route) => {
    for (const origin of [HOST, "null", null]) {
      const { status, body } = await nexaBrowser().call(route, { body: {}, origin, params: { arena: arena.slug } });
      expect({ status, codigo: body.erro?.codigo }).toEqual({ status: 403, codigo: "sem_permissao" });
    }
  });
});

describe("the log and the errors", () => {
  it("have no password, code, address, phone, token or name", async () => {
    const lines: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, method).mockImplementation((...parts) => void lines.push(parts.map(String).join(" ")));

    const page = browser();
    await enter(page, person.email, "senha errada");
    await enter(page, person.telefone, PASSWORD, arena.slug);
    mail.mockRejectedValueOnce(new Error(`refused: ${person.email}`));
    await page.call("POST /senha/codigo", { body: { email: person.email } });
    await page.call("POST /senha/codigo", { body: { email: person.email } });
    const code = codeFor(person.email);
    mail.mockRejectedValueOnce(new Error("refused: nova@exemplo.example"));
    await page.call("POST /eu/email/codigo", { body: { senha_atual: PASSWORD, email: "nova@exemplo.example" } });
    await page.call("POST /senha/nova", { body: { como: "codigo", email: person.email, codigo: code, senha: OTHER_PASSWORD } });
    // An error of the database quotes the values of the query.
    const broken = { DB_AUTH: { connectionString: env.DB_AUTH.connectionString.replace(/\/[^/?]+(\?|$)/, "/nao_existe$1") } } as Partial<typeof env>;
    const answers = [
      await page.call("POST /entrar", { body: { login: person.email, senha: PASSWORD }, env: broken }),
      await page.call("GET /eu", { env: broken }),
    ];
    expect(answers.map(({ status }) => status)).toEqual([500, 500]);
    expect(lines.length).toBeGreaterThan(2);
    const [token = ""] = page.jar.values();
    const written = lines.join("\n") + JSON.stringify(answers.map(({ body }) => body));
    for (const secret of [PASSWORD, OTHER_PASSWORD, "senha errada", code, person.email, "nova@exemplo.example", person.telefone.slice(3), token.slice(0, 20), arena.slug]) {
      expect(written).not.toContain(secret);
    }
    expect(mailTo(person.email).length).toBeGreaterThan(0);
  });

  it("never have the token of an invite, even when the route breaks", async () => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    const token = "um-token-que-ninguem-pode-ler-no-log";
    const broken = { DB_AUTH: { connectionString: "postgres://ninguem:nada@127.0.0.1:1/nada" } } as Partial<typeof env>;
    const params = { arena: arena.slug, token };
    const answers = [
      await browser().call("GET /:arena/convites/:token", { params, env: broken }),
      await browser().call("POST /:arena/convites/:token/codigo", { params, env: broken, body: { email: person.email } }),
      await browser().call("POST /:arena/convites/:token", { params, env: broken, body: {} }),
    ];
    expect(answers.map(({ status }) => status)).toEqual([500, 500, 500]);
    const written = JSON.stringify([lines.mock.calls, answers.map(({ body }) => body)]);
    expect(written).toContain("/:arena/convites/:token");
    for (const secret of [token, arena.slug, person.email]) expect(written).not.toContain(secret);
  });

  it("answers from the address of the app only, with nothing kept by the browser", async () => {
    const response = await api.request(`${HOST}/api/v1/eu`, {}, env);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
