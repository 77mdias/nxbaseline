import { type ChildProcess, spawn } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** The real build, running in workerd: one Worker answers pages, API, queue and cron. */
let server: ChildProcess;
let origin = "";
let output = "";

async function until<T>(read: () => T | undefined, what: string, seconds: number): Promise<T> {
  for (let tries = 0; tries < seconds * 10; tries++) {
    const value = read();
    if (value) return value;
    if (server.exitCode !== null) throw new Error(`the server stopped:\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`gave up waiting for ${what}`);
}

beforeAll(async () => {
  // A machine short of memory takes a while to load the build, so the wait is generous.
  // No test here reaches a database; the address only has to exist for the Worker to start.
  const database = "postgres://nobody:nothing@127.0.0.1:1/none";
  server = spawn("node_modules/.bin/vite", ["preview", "--bypass-lock", "--host", "127.0.0.1"], {
    env: {
      ...process.env,
      NO_COLOR: "1",
      CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB_APP: database,
      CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB_AUTH: database,
    },
  });
  for (const stream of [server.stdout, server.stderr]) stream?.on("data", (chunk) => (output += chunk));
  origin = await until(() => /Local:\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1], "the preview server", 60);
}, 65_000);

afterAll(() => void server.kill());

const nonceOf = (response: Response) =>
  /script-src 'self' 'nonce-([^']+)'/.exec(response.headers.get("Content-Security-Policy") ?? "")?.[1];

describe("pages", () => {
  it("reads the API inside the process", async () => {
    const response = await fetch(origin);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Serviço no ar");
  });

  it("puts the nonce of the response in every script and uses no inline style", async () => {
    for (const path of ["/", "/nao-existe"]) {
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
    expect((await fetch(`${origin}/entrar`)).status).toBe(404);
    expect((await fetch(origin, { method: "POST" })).status).toBe(405);
  });
});

it("serves the hashed files with a long cache", async () => {
  const html = await (await fetch(origin)).text();
  const script = /\/_next\/static\/[^"']+\.js/.exec(html)?.[0];
  const response = await fetch(origin + script);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("immutable");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
});

it("answers the API with the security headers", async () => {
  const response = await fetch(`${origin}/api/vivo`);
  expect(await response.json()).toEqual({ vivo: true });
  expect(response.headers.get("Strict-Transport-Security")).toBeTruthy();
  expect((await fetch(`${origin}/api/v1/entrar`, { method: "POST" })).status).toBe(403);
});

it("runs the cron, which goes through the queue and comes back to the same Worker", async () => {
  const response = await fetch(`${origin}/cdn-cgi/local/scheduled?format=json`);
  expect(await response.json()).toMatchObject({ outcome: "ok" });
  const line = await until(() => /\{"evento":"tarefa".*\}/.exec(output)?.[0], "the queue", 20);
  expect(JSON.parse(line)).toMatchObject({ codigo: "rotina_global", resultado: "ok" });
});
