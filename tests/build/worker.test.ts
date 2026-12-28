import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrationVersions } from "../../db/migrations";
import { startServer } from "./server";

/** The real build, running in workerd: one Worker answers pages, API, queue and cron. */
let server: ReturnType<typeof startServer>;
let origin = "";

beforeAll(async () => {
  // No test here reaches a database; the address only has to exist for the Worker to start.
  const database = "postgres://nobody:nothing@127.0.0.1:1/none";
  server = startServer("vite", ["preview", "--bypass-lock", "--host", "127.0.0.1"], {
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB_APP: database,
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB_AUTH: database,
    BETTER_AUTH_SECRET: "segredo-de-brincadeira-que-nao-protege-nada",
    CHAVE_HASH_V1: "chave-de-brincadeira-que-nao-protege-nada",
  });
  origin = await server.printed(/Local:\s+(http:\/\/127\.0\.0\.1:\d+)/, "the preview server", 60);
}, 65_000);

afterAll(() => server.stop());

const nonceOf = (response: Response) =>
  /script-src 'self' 'nonce-([^']+)'/.exec(response.headers.get("Content-Security-Policy") ?? "")?.[1];

describe("pages", () => {
  it("shows the landing and its policy, and the terms and the policy of the app", async () => {
    const pages = [["/", "O mês inteiro"], ["/privacidade", "Política de Privacidade<"], ["/termos", "Termos de Uso<"], ["/privacidade/sistema", "Política de Privacidade do NxBaseline<"]];
    for (const [path, title] of pages) {
      const response = await fetch(origin + path);
      expect(response.status).toBe(200);
      expect(await response.text()).toMatch(new RegExp(`<h1[^>]*>${title}`));
    }
  });

  it("puts the nonce of the response in every script and uses no inline style", async () => {
    for (const path of ["/", "/termos", "/pagina/que/nao-existe", "/entrar?aviso=sessao", "/arena-exemplo/convite/um-token"]) {
      const response = await fetch(origin + path);
      const nonce = nonceOf(response);
      const html = await response.text();
      const scripts = html.match(/<script[^>]*>/g) ?? [];
      expect(nonce).toBeTruthy();
      expect(scripts.length).toBeGreaterThan(0);
      expect(scripts.filter((tag) => !tag.includes(`nonce="${nonce}"`))).toEqual([]);
      expect(html).not.toMatch(/<style|\sstyle=|\son[a-z]+="/);
    }
  });

  it("never repeats a nonce nor accepts one from the client", async () => {
    const headers = { "Content-Security-Policy": "script-src 'nonce-from-client'" };
    const [first, second] = await Promise.all([fetch(origin, { headers }), fetch(origin, { headers })]);
    expect(nonceOf(first)).not.toBe(nonceOf(second));
    expect(await first.text()).not.toContain("from-client");
    await second.text();
  });

  it("answers 404 for a screen that does not exist yet, and refuses writes", async () => {
    expect((await fetch(`${origin}/arena-exemplo/gestor/caixa`)).status).toBe(404);
    expect((await fetch(origin, { method: "POST" })).status).toBe(405);
  });
});

const referrerPolicy = async (path: string) => (await fetch(origin + path, { redirect: "manual" })).headers.get("Referrer-Policy");

it("keeps the address of an invite, which has its token, from every other request, and only that one", async () => {
  for (const path of ["/arena-exemplo/convite/um-token", "/arena-exemplo/convite/um-token?a=1", "/arena-exemplo/convite/um/token"]) {
    expect([path, await referrerPolicy(path)]).toEqual([path, "no-referrer"]);
  }
  for (const path of ["/", "/entrar?aviso=sessao", "/arena-exemplo", "/arena-exemplo/convite", "/api/vivo"]) {
    expect([path, await referrerPolicy(path)]).toEqual([path, "same-origin"]);
  }
});

it("opens the entrance, and gives nothing of a panel nor a page to keep to whoever is not signed in", async () => {
  expect(await (await fetch(`${origin}/entrar?aviso=sessao`)).text()).toMatch(/<h1[^>]*>Entre na sua arena\./);
  for (const path of ["/arena-exemplo/gestor", "/arena-exemplo/eu/aulas", "/arena-exemplo/conta"]) {
    const response = await fetch(origin + path, { redirect: "manual" });
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.text()).not.toMatch(/Nada para hoje|aula marcada|<h1[^>]*>Minha conta/);
  }
});

it("shows the panel of Nexa like any page that does not exist, at an address that is not its own", async () => {
  for (const path of ["/nexa", "/nexa/entrar?aviso=sessao", "/nexa/arenas", "/nexa/arenas/nova", "/nexa/arenas/um-id", "/nexa/contas"]) {
    const response = await fetch(origin + path, { redirect: "manual" });
    expect([path, response.status]).toEqual([path, 404]);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    const html = await response.text();
    expect(html).toMatch(/<h1[^>]*>Bola fora\./);
    expect(html).not.toMatch(/Painel da Nexa|· Nexa|Trocar e-mail|Cadastrar arena/);
  }
});

it("sends what draws the QR to no other page", async () => {
  const dir = "dist/client/_next/static";
  const scripts = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".js"));
  const encoder = scripts.filter((file) => readFileSync(`${dir}/${file}`, "utf8").includes("uqr only supports"));
  expect(encoder).toHaveLength(1);
  // Another page would have to name it, in its HTML or in a script of its own.
  const name = encoder[0]?.split("/").at(-1) ?? "";
  for (const path of ["/", "/privacidade", "/entrar?aviso=sessao", "/arena-exemplo/convite/um-token"]) {
    expect(await (await fetch(origin + path)).text()).not.toContain(name);
  }
});

it("serves the hashed files with a long cache, but not the 404 of a missing one", async () => {
  const html = await (await fetch(origin)).text();
  const script = /\/_next\/static\/[^"']+\.js/.exec(html)?.[0];
  const response = await fetch(origin + script);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("immutable");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  const missing = await fetch(`${origin}/_next/static/chunks/outra-versao.js`);
  expect(missing.status).toBe(404);
  expect(missing.headers.get("Cache-Control")).toContain("no-store");
});

it("sends every other file through the Worker: a new one goes in `run_worker_first`, in wrangler.jsonc", async () => {
  const files = readdirSync("dist/client", { recursive: true, encoding: "utf8" }).filter((file) => !file.startsWith("_next/static/"));
  expect(files).toContain("favicon.svg");
  const responses = await Promise.all(files.map((file) => fetch(`${origin}/${file}`)));
  expect(files.filter((_file, index) => !responses[index]?.headers.has("Content-Security-Policy"))).toEqual([]);
});

it("keeps the fonts for 30 days, but not the 404 of a missing one", async () => {
  const font = await fetch(`${origin}/fonts/figtree-latin-var.woff2`);
  expect(font.headers.get("Cache-Control")).toBe("public, max-age=2592000");
  const again = await fetch(font.url, { headers: { "If-None-Match": font.headers.get("ETag") ?? "" } });
  expect([again.status, again.headers.get("Cache-Control")]).toEqual([304, "public, max-age=2592000"]);
  const missing = await fetch(`${origin}/fonts/nao-existe.woff2`);
  expect(missing.status).toBe(404);
  expect(missing.headers.get("Cache-Control") ?? "").not.toContain("2592000");
});

it("carries the migrations it needs, for the health check, and no way to divert an e-mail to Mailpit", async () => {
  const code = readdirSync("dist/server", { recursive: true, encoding: "utf8" }).filter((file) => /\.m?js$/.test(file));
  const having = (text: string) => code.filter((file) => readFileSync(`dist/server/${file}`, "utf8").includes(text));
  expect(having(migrationVersions().join())).not.toEqual([]);
  expect(having("MAILPIT_URL")).toEqual([]);
  expect((await fetch(`${origin}/api/saude`)).status).toBe(503);
});

it("answers the API with the security headers", async () => {
  const response = await fetch(`${origin}/api/vivo`);
  expect(await response.json()).toEqual({ vivo: true });
  // Only in staging.
  expect(response.headers.has("X-Robots-Tag")).toBe(false);
  expect(response.headers.get("Strict-Transport-Security")).toBeTruthy();
  expect((await fetch(`${origin}/api/v1/entrar`, { method: "POST" })).status).toBe(403);
});

it("runs the cron, which goes through the queue and comes back to the same Worker", async () => {
  const response = await fetch(`${origin}/cdn-cgi/local/scheduled?format=json`);
  expect(await response.json()).toMatchObject({ outcome: "ok" });
  const line = await server.printed(/(\{"evento":"tarefa".*\})/, "the queue", 20);
  // Without a database here the routine itself fails; what it does is in tests/db/discard.test.ts.
  expect(JSON.parse(line)).toMatchObject({ codigo: "rotina_global", resultado: "falhou" });
});
