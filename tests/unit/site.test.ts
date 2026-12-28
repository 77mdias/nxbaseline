import { describe, expect, it } from "vitest";
import { experimental_readRawConfig as readRawConfig } from "wrangler";
import { api } from "@/server/api";
import { listRoutes } from "@/server/api/access";
import type { Env } from "@/server/env";
import site from "@/site";

const HOST = "https://nxbaseline.wdias.tech";
const DEMO = "/api/v1/publico/demonstracoes";

const send = (path: string, init?: RequestInit) =>
  site.fetch(new Request(HOST + path, init) as Parameters<typeof site.fetch>[0], {} as Env, {} as ExecutionContext);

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
