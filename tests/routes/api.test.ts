import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/server/api";
import { requireRole } from "@/server/api/access";
import { answerError } from "@/server/api/create";
import { refuseForeignOrigin } from "@/server/api/origin";
import type { ApiEnv, Env } from "@/server/env";
import { Hono } from "hono";
import { migrationVersions } from "../../db/migrations";
import { hyperdrive, ownerUrl } from "../db/connection";
import { owner } from "../db/fixtures";

const HOST = "https://nxbaseline.wdias.tech";
const databases = (app = hyperdrive("nx_app"), auth = hyperdrive("nx_auth")) => ({ DB_APP: app, DB_AUTH: auth }) as Env;

afterEach(() => void vi.restoreAllMocks());

const unavailable = { erro: { codigo: "banco_indisponivel", mensagem: "Banco de dados fora do ar." } };

async function health(env: Env, version?: string) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const response = await api.request(`${HOST}/api/saude`, { headers: version ? { "X-Versao": version } : {} }, env);
  const lines = log.mock.calls.map(([line]) => JSON.parse(line as string));
  log.mockRestore();
  return { status: response.status, body: await response.json(), lines };
}

describe("health", () => {
  it("answers /api/vivo without any database", async () => {
    const response = await api.request(`${HOST}/api/vivo`, {}, {});
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers 200 with the database of this code, and with one ahead of it", async () => {
    const ok = { status: 200, body: { banco: true }, lines: [] };
    expect(await health(databases())).toEqual(ok);
    await owner`insert into schema_migrations (version) values ('20990101000000')`;
    try {
      expect(await health(databases())).toEqual(ok);
    } finally {
      await owner`delete from schema_migrations where version = '20990101000000'`;
    }
  });

  // Two pull requests may go in out of the order of their migrations.
  it("answers 503 while any migration is missing, even if later ones are there", async () => {
    const versions = migrationVersions();
    expect(versions.length).toBeGreaterThan(2);
    for (const version of versions) {
      await owner`delete from schema_migrations where version = ${version}`;
      try {
        const lines = [{ evento: "saude", resultado: "banco_atrasado_ou_papel_errado" }];
        expect(await health(databases())).toEqual({ status: 503, body: unavailable, lines });
      } finally {
        await owner`insert into schema_migrations (version) values (${version})`;
      }
    }
  });

  it("answers 503 when a connection has the role of the other, or of the owner", async () => {
    for (const env of [
      databases(hyperdrive("nx_auth"), hyperdrive("nx_app")),
      databases({ connectionString: ownerUrl }),
      databases(undefined, { connectionString: ownerUrl }),
    ]) {
      expect(await health(env)).toMatchObject({ status: 503, body: unavailable });
    }
  });

  it("answers 503 to whoever asks for another version, and does not say its own", async () => {
    const env = { ...databases(), VERSAO: { id: "esta-versao", tag: "", timestamp: "" } };
    expect((await health(env, "esta-versao")).status).toBe(200);
    expect((await health(env)).status).toBe(200);
    const lines = [{ evento: "saude", resultado: "outra_versao" }];
    expect(await health(env, "outra")).toEqual({ status: 503, body: unavailable, lines });
    expect((await health(databases(), "outra")).status).toBe(503);
  });

  it("answers 503 in staging without the list of who may get e-mail", async () => {
    const staging = { ...databases(), AMBIENTE: "homologacao" } as const;
    const lines = [{ evento: "saude", resultado: "sem_lista_de_email" }];
    for (const list of [undefined, "", " , "]) {
      expect(await health({ ...staging, EMAIL_PERMITIDOS: list })).toEqual({ status: 503, body: unavailable, lines });
    }
    expect((await health({ ...staging, EMAIL_PERMITIDOS: "pessoa@example.com" })).status).toBe(200);
  });

  it("answers 503 without one of the databases, and shows no address or cause", async () => {
    const nowhere = { connectionString: "postgres://someone:hidden@127.0.0.1:1/x" };
    const lines = [{ evento: "saude", resultado: "banco_sem_resposta" }];
    for (const env of [databases(nowhere), databases(undefined, nowhere)]) {
      expect(await health(env)).toEqual({ status: 503, body: unavailable, lines });
    }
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
