import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/server/api";
import { requireRole } from "@/server/api/access";
import { answerError } from "@/server/api/create";
import { refuseForeignOrigin } from "@/server/api/origin";
import type { ApiEnv, Env } from "@/server/env";
import { Hono } from "hono";

const HOST = "https://nxbaseline.wdias.tech";
const database = (connectionString: string) => ({ DB_APP: { connectionString } }) as Env;

afterEach(() => void vi.restoreAllMocks());

describe("health", () => {
  it("answers /api/vivo without any database", async () => {
    const response = await api.request(`${HOST}/api/vivo`, {}, {});
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers /api/saude when the database does", async () => {
    const url = process.env.DATABASE_URL_OWNER;
    if (!url) throw new Error("DATABASE_URL_OWNER is not set");
    const response = await api.request(`${HOST}/api/saude`, {}, database(url));
    expect(response.status).toBe(200);
  });

  it("answers 503 without a database, and shows no address or cause", async () => {
    const response = await api.request(`${HOST}/api/saude`, {}, database("postgres://someone:hidden@127.0.0.1:1/x"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      erro: { codigo: "banco_indisponivel", mensagem: "Banco de dados fora do ar." },
    });
  });
});

describe("routes that do not exist yet", () => {
  it.each(["/api/v1/arena-exemplo/gestor/caixa", "/api/outra"])("answers 404 on %s", async (path) => {
    const response = await api.request(HOST + path, {}, { APP_URL: HOST, NEXA_URL: "https://nxbaseline-nexa.wdias.tech" });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ erro: { codigo: "nao_encontrado" } });
  });
});

describe("origin of writes", () => {
  const app = new Hono<ApiEnv>();
  app.use(refuseForeignOrigin);
  app.all("*", (c) => c.text("reached"));
  const send = (method: string, path: string, origin?: string) =>
    app.request(HOST + path, { method, headers: { "Content-Type": "application/json", ...(origin && { Origin: origin }) } });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("accepts %s only from this very origin", async (method) => {
    expect((await send(method, "/api/v1/sair", HOST)).status).toBe(200);
    for (const origin of [undefined, "null", "https://outro.wdias.tech", "http://nxbaseline.wdias.tech", `${HOST}.example.com`]) {
      expect((await send(method, "/api/v1/sair", origin)).status).toBe(403);
    }
  });

  it("does not ask for it on reads", async () => {
    expect((await send("GET", "/api/v1/eu")).status).toBe(200);
  });

  it("leaves out only the webhooks, which use no cookie", async () => {
    expect((await send("POST", "/api/v1/webhooks/asaas/1")).status).toBe(200);
    expect((await send("POST", "/api/v1/webhooks")).status).toBe(403);
    expect((await send("POST", "/api/v1/arena-exemplo/webhooks/asaas")).status).toBe(403);
    expect((await send("POST", "/api/v1/webhooks/../sair")).status).toBe(403);
  });

  it("is on in the real API", async () => {
    const response = await api.request(`${HOST}/api/v1/entrar`, { method: "POST" }, {});
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ erro: { codigo: "sem_permissao" } });
  });
});

describe("roles", () => {
  it("keeps every route that is not public closed while there is no session", async () => {
    const app = new Hono<ApiEnv>();
    app.get("/gestor", requireRole("gestor"), (c) => c.text("open"));
    app.get("/publico", requireRole("publico"), (c) => c.text("open"));
    expect((await app.request("/gestor")).status).toBe(401);
    expect((await app.request("/publico")).status).toBe(200);
  });
});

describe("unexpected errors", () => {
  it("answers 500 and logs only the kind of error", async () => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    const app = new Hono<ApiEnv>();
    app.get("/quebra", () => {
      throw new TypeError("telefone 11 90000-0000");
    });
    app.onError(answerError);
    const response = await app.request("/quebra", {}, {});
    expect(response.status).toBe(500);
    expect((await response.text()) + lines.mock.calls.join()).not.toContain("90000");
    expect(JSON.parse(lines.mock.calls[0]?.[0] as string)).toEqual({ evento: "erro_api", rota: "/quebra", codigo: "TypeError" });
  });
});
