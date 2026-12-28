import { afterEach, describe, expect, it, vi } from "vitest";
import { experimental_readRawConfig as readRawConfig } from "wrangler";
import { api } from "@/server/api";
import { listRoutes } from "@/server/api/access";
import type { Env } from "@/server/env";
import site from "@/site";

// This module only exists in the Workers runtime.
vi.mock("cloudflare:email", () => ({
  EmailMessage: class {
    constructor(
      readonly from: string,
      readonly to: string,
      readonly raw: string,
    ) {}
  },
}));

const HOST = "https://nxbaseline.wdias.tech";
const DEMO = "/api/v1/publico/demonstracoes";

const send = (path: string, init?: RequestInit, env: object = {}) =>
  site.fetch(new Request(HOST + path, init) as Parameters<typeof site.fetch>[0], env as Env, {} as ExecutionContext);

describe("the landing has only the demonstration request", () => {
  it("answers 404 on every other route of the API", async () => {
    const others = listRoutes(api).filter(({ path }) => path !== DEMO);
    expect(others.map(({ path }) => path)).toContain("/api/saude");
    for (const { method, path } of [...others, { method: "GET", path: "/api/v1/arena-exemplo/gestor/caixa" }]) {
      const response = await send(path, { method, headers: { Origin: HOST } });
      expect(`${method} ${path} ${response.status}`).toBe(`${method} ${path} 404`);
    }
  });

  it("refuses a request from another origin, or without one", async () => {
    expect((await send(DEMO, { method: "POST" })).status).toBe(403);
    expect((await send(DEMO, { method: "POST", headers: { Origin: "https://outro.wdias.tech" } })).status).toBe(403);
    expect((await send(DEMO, { method: "POST", headers: { Origin: HOST } })).status).not.toBe(403);
  });

  it("sends plain http to https", async () => {
    const request = new Request(HOST.replace("https", "http") + DEMO, { method: "POST" });
    const response = await site.fetch(request as Parameters<typeof site.fetch>[0], {} as Env, {} as ExecutionContext);
    expect(response.status).toBe(308);
    expect(response.headers.get("Location")).toBe(HOST + DEMO);
  });
});

type Deliver = (message: { raw: string }) => Promise<void>;
const accept: Deliver = async () => {};
/** Its error quotes the whole text of the message. */
const refuse: Deliver = async ({ raw }) => {
  throw new Error(Buffer.from(raw.split("\r\n\r\n")[1] ?? "", "base64").toString());
};

describe("the landing sends the request by e-mail", () => {
  const FORM = {
    nome: "Fulana Exemplo",
    nome_arena: "Arena Exemplo",
    cidade: "Cidade Exemplo",
    uf: "SP",
    quadras: "3_5",
    contato_tipo: "whatsapp",
    contato: "(11) 90000-0000",
    site: "",
  };
  const allow = { limit: async () => ({ success: true }) };
  const unavailable = { erro: { codigo: "envio_indisponivel" } };

  afterEach(() => void vi.restoreAllMocks());

  it.each([
    ["201 when the message is accepted", accept, 201, { recebido: true }, 1],
    ["502 when it is refused, even if the error quotes it", refuse, 502, unavailable, 1],
    ["502 without the EMAIL binding", undefined, 502, unavailable, 0],
  ])("answers %s, and logs nothing of the form", async (_case, deliver, status, answer, times) => {
    const lines = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const sendMessage = vi.fn<Deliver>(deliver);
    const response = await send(
      DEMO,
      { method: "POST", headers: { Origin: HOST }, body: JSON.stringify(FORM) },
      { EMAIL: deliver && { send: sendMessage }, DEMO_LIMIT_IP: allow, DEMO_LIMIT_TOTAL: allow },
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject(answer);
    expect(sendMessage).toHaveBeenCalledTimes(times);
    // This is the whole log.
    expect(lines.flatMap(({ mock }) => mock.calls.map(([entry]) => JSON.parse(entry as string)))).toEqual([
      { evento: "pedido_demo", rota: DEMO, codigo: status, duracao_ms: expect.any(Number) },
    ]);
  });
});

describe("wrangler.site.jsonc", () => {
  const { rawConfig } = readRawConfig({ config: "wrangler.site.jsonc" });

  it("has no database, queue, cron or any other resource", () => {
    expect(Object.keys(rawConfig).toSorted()).toEqual(
      [
        "$schema",
        "name",
        "main",
        "compatibility_date",
        "compatibility_flags",
        "workers_dev",
        "preview_urls",
        "routes",
        "observability",
        "assets",
        "send_email",
        "ratelimits",
      ].toSorted(),
    );
  });

  it("has one address, records no request and carries no e-mail recipient", () => {
    expect(rawConfig).toMatchObject({
      name: "nxbaseline",
      workers_dev: false,
      preview_urls: false,
      routes: [{ pattern: "nxbaseline.wdias.tech", custom_domain: true }],
      observability: { logs: { invocation_logs: false }, traces: { enabled: false } },
    });
    expect(rawConfig.send_email).toEqual([{ name: "EMAIL" }]);
  });

  it("counts each limit on its own", () => {
    expect(rawConfig.ratelimits).toMatchObject([
      { name: "DEMO_LIMIT_IP", simple: { limit: 5, period: 60 } },
      { name: "DEMO_LIMIT_TOTAL", simple: { limit: 20, period: 60 } },
    ]);
    expect(new Set(rawConfig.ratelimits?.map(({ namespace_id }) => namespace_id)).size).toBe(2);
  });
});
