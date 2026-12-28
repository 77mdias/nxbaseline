import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { unstable_readConfig as readConfig } from "wrangler";
import { startServer } from "./server";

/** The same build, with the settings of staging: it is a build for it, without building again. */
const CONFIG = "dist/server/homologacao.json";
let server: ReturnType<typeof startServer>;
let origin = "";

beforeAll(async () => {
  const built = JSON.parse(readFileSync("dist/server/wrangler.json", "utf8")) as { assets: object };
  const { vars, secrets, version_metadata, assets } = readConfig({ config: "wrangler.jsonc", env: "homologacao" });
  const staging = { ...built, vars, secrets, version_metadata, assets: { ...assets, ...built.assets, run_worker_first: assets?.run_worker_first } };
  writeFileSync(CONFIG, JSON.stringify(staging));

  const database = "postgres://nobody:nothing@127.0.0.1:1/none";
  // Its own port for the inspector: the landing runs at the same time, and both would take the usual one.
  const args = ["dev", "--config", CONFIG, "--ip", "127.0.0.1", "--port", "0", "--inspector-port", "0", "--host", "localhost"];
  server = startServer("wrangler", args, {
    WRANGLER_SEND_METRICS: "false",
    WRANGLER_WRITE_LOGS: "false",
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB_APP: database,
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB_AUTH: database,
    BETTER_AUTH_SECRET: "segredo-de-brincadeira-que-nao-protege-nada",
    CHAVE_HASH_V1: "chave-de-brincadeira-que-nao-protege-nada",
    EMAIL_PERMITIDOS: "pessoa@example.com",
  });
  origin = await server.printed(/Ready on (http:\/\/127\.0\.0\.1:\d+)/, "staging", 60);
}, 65_000);

afterAll(() => {
  server.stop();
  rmSync(CONFIG, { force: true });
});

it("keeps search engines away from every answer: pages, API, files and errors", async () => {
  const files = readdirSync("dist/client", { recursive: true, encoding: "utf8" }).filter((file) => /\.\w+$/.test(file) && !file.startsWith("."));
  const hashed = files.find((file) => /^_next\/static\/.+\.js$/.test(file));
  expect(hashed).toBeTruthy();
  const paths = ["", "privacidade", "pagina/que/nao/existe", "api/vivo", "api/saude", "api/nada", "_next/static/nao-existe.js", ...files];
  const answers = await Promise.all(paths.map(async (path) => ({ path, response: await fetch(`${origin}/${path}`) })));
  expect(answers.filter(({ response }) => response.headers.get("X-Robots-Tag") !== "noindex, nofollow").map(({ path }) => path)).toEqual([]);
  expect((await fetch(origin, { method: "POST" })).headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

  const statusOf = (path?: string) => answers.find((answer) => answer.path === path)?.response.status;
  expect(["", "api/vivo", "api/saude", "_next/static/nao-existe.js", hashed].map(statusOf)).toEqual([200, 200, 503, 404, 200]);
  // Through the Worker, the hashed files still keep their long cache.
  expect(answers.find(({ path }) => path === hashed)?.response.headers.get("Cache-Control")).toContain("immutable");
});
