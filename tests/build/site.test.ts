import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { isAddress, publish, redirectsToHttps, siteProblems, undatedPages } from "../../scripts/site-publish";
import { startServer } from "./server";

/** The landing as it is published: files of `dist/site` and `src/site.ts`, running in workerd. */
let server: ReturnType<typeof startServer>;
let origin = "";

beforeAll(async () => {
  const args = ["dev", "--config", "wrangler.site.jsonc", "--ip", "127.0.0.1", "--port", "0", "--host", "localhost"];
  server = startServer("wrangler", args, { WRANGLER_SEND_METRICS: "false", WRANGLER_WRITE_LOGS: "false" });
  origin = await server.printed(/Ready on (http:\/\/127\.0\.0\.1:\d+)/, "the landing", 60);
}, 65_000);

afterAll(() => server.stop());

const pages = readdirSync("dist/site")
  .filter((file) => file.endsWith(".html"))
  .map((file) => (file === "index.html" ? "/" : `/${file.slice(0, -".html".length)}`));

it("passes the same check that runs after publishing", async () => {
  expect(await siteProblems(origin)).toEqual([]);
});

it("fails that check on a site that is not this one, and on plain http that stays on http", async () => {
  const other = createServer((request, response) => {
    const moved = request.headers.host?.startsWith("localhost");
    response.writeHead(moved ? 308 : 200, moved ? { Location: `https://${request.headers.host}${request.url}` } : {}).end("other");
  }).listen(0);
  const { port } = other.address() as AddressInfo;
  try {
    const problems = (await siteProblems(`http://127.0.0.1:${port}`)).join("\n");
    expect(problems).toContain("Content-Security-Policy");
    expect(problems).toContain("diferente do arquivo publicado");
    expect(problems).toContain("/api/saude respondeu 200, e não o 404 da API");
    expect(await redirectsToHttps(`127.0.0.1:${port}`)).toBe(false);
    expect(await redirectsToHttps(`localhost:${port}`)).toBe(true);
  } finally {
    other.close();
  }
});

it("fails that check on a script that Cloudflare adds only for browsers", async () => {
  const beacon = "https://static.cloudflareinsights.com/beacon.min.js";
  const proxy = createServer(async (request, response) => {
    const page = await fetch(origin + request.url);
    const html = await page.text();
    const browser = request.headers.accept?.includes("text/html") && request.headers["user-agent"]?.startsWith("Mozilla/");
    page.headers.forEach((value, name) => void (/^(content-(length|encoding)|transfer-encoding)$/.test(name) || response.setHeader(name, value)));
    response.writeHead(page.status).end(browser ? html.replace("</body>", `<script defer src="${beacon}"></script></body>`) : html);
  }).listen(0);
  const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  try {
    // Without the headers of a browser, nothing looks wrong.
    expect(await (await fetch(address)).text()).toBe(await (await fetch(origin)).text());
    expect(await siteProblems(address)).toEqual(
      pages
        .filter((path) => path !== "/404")
        .flatMap((path) => [`${path} carrega script de outro endereço: ${beacon}`, expect.stringContaining(`${path} chega diferente`)]),
    );
  } finally {
    proxy.close();
  }
});

describe("content security policy", () => {
  it.each(pages)("has the hash of every inline script of %s, and nothing it would block", async (path) => {
    const response = await fetch(origin + path);
    const policy = response.headers.get("Content-Security-Policy") ?? "";
    const html = await response.text();
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(([, code = ""]) => code);
    const missing = inline.filter((code) => !policy.includes(`'sha256-${createHash("sha256").update(code).digest("base64")}'`));
    expect(missing).toEqual([]);
    expect(html).not.toMatch(/<style|\sstyle=|\son[a-z]+="|\snonce=/);
    expect(html.match(/<script[^>]*\ssrc="(?!\/_next\/)/g)).toBeNull();
  });

  it("opens nothing else", async () => {
    const policy = (await fetch(origin)).headers.get("Content-Security-Policy") ?? "";
    expect(policy).toMatch(/script-src 'self'(?: 'sha256-[\w+/=]+')+;/);
    expect(policy).not.toMatch(/unsafe|nonce|https?:|\*/);
    expect(policy).toContain("upgrade-insecure-requests");
  });
});

describe("cache", () => {
  it("revalidates the page, and the 304 keeps the headers", async () => {
    const page = await fetch(origin);
    expect(page.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    const again = await fetch(origin, { headers: { "If-None-Match": page.headers.get("ETag") ?? "" } });
    expect(again.status).toBe(304);
    for (const name of ["Cache-Control", "Content-Security-Policy", "Strict-Transport-Security", "Referrer-Policy"]) {
      expect(again.headers.get(name)).toBe(page.headers.get(name));
    }
  });

  it("keeps the hashed files, but not the 404 of a missing one", async () => {
    const files = [...(await (await fetch(origin)).text()).matchAll(/"(\/_next\/static\/[^"\\]+)"/g)].map(([, file]) => file);
    expect(files.length).toBeGreaterThan(0);
    for (const file of new Set(files)) {
      expect((await fetch(origin + file)).headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    }
    const missing = await fetch(`${origin}/_next/static/chunks/outra-versao.js`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).not.toContain("immutable");
  });

  it("keeps the fonts for 30 days, but not the 404 of a missing one", async () => {
    for (const file of readdirSync("dist/site/fonts").filter((name) => name.endsWith(".woff2"))) {
      expect((await fetch(`${origin}/fonts/${file}`)).headers.get("Cache-Control")).toBe("public, max-age=2592000");
    }
    const missing = await fetch(`${origin}/fonts/nao-existe.woff2`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
  });
});

it("has its own 404 page, and publishes nothing but the files of the site", async () => {
  for (const path of ["/nao-existe", "/arena-exemplo/gestor", "/_headers", "/.vite/manifest.json", "/landing/PROMPTS.md"]) {
    const response = await fetch(origin + path);
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(html).toContain("Bola fora.");
    // The way out of the file is the landing: the sign-in is not on air with it.
    expect(html).toMatch(/<a [^>]*href="\/"[^>]*>Ir para o início<\/a>/);
  }
});

it("answers the API with the security headers", async () => {
  const response = await fetch(`${origin}/api/v1/publico/demonstracoes`, { method: "POST" });
  expect(response.status).toBe(403);
  expect(response.headers.get("Content-Security-Policy")).toContain("script-src 'self';");
  expect(response.headers.get("Strict-Transport-Security")).toBeTruthy();
});

describe("publishing", () => {
  const recipient = `destino-${randomUUID()}@example.com`;
  let temporary = "";

  beforeAll(() => {
    temporary = mkdtempSync(`${tmpdir()}/site-test-`);
    vi.stubEnv("TMPDIR", temporary);
    // Where wrangler would leave its log, if it wrote one.
    vi.stubEnv("WRANGLER_LOG_PATH", temporary);
  });
  afterEach(() => void vi.restoreAllMocks());
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(temporary, { recursive: true });
  });

  it("leaves the recipient in no file and in no output", () => {
    const lines = vi.spyOn(console, "log").mockImplementation(() => {});
    publish(recipient, true);
    const output = lines.mock.calls.join("\n");
    expect(output).toContain("env.EMAIL ((e-mail oculto))");
    expect(output).not.toContain(recipient);
    expect(readdirSync(temporary)).toEqual([]);
    const search = ["-rlF", recipient, ".", "--exclude-dir=node_modules", "--exclude-dir=.git"];
    // grep ends with 1 when it finds nothing.
    expect(() => execFileSync("grep", search, { encoding: "utf8" })).toThrow(expect.objectContaining({ status: 1 }));
  });

  it("erases the configuration when wrangler fails", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("NODE_OPTIONS", "--require=/nao-existe.cjs");
    expect(() => publish(recipient, true)).toThrow("wrangler");
    expect(readdirSync(temporary)).toEqual([]);
  });

  it("finds the page without the date of publication", () => {
    const file = `${temporary}/privacidade.html`;
    try {
      writeFileSync(file, "<p>Vale desde [data da publicação].</p>");
      expect(undatedPages(temporary)).toEqual(["privacidade.html"]);
      writeFileSync(file, "<p>Vale desde 2 de janeiro de 2027.</p>");
      expect(undatedPages(temporary)).toEqual([]);
    } finally {
      rmSync(file);
    }
  });

  it("refuses what is not one address", () => {
    expect(isAddress(recipient)).toBe(true);
    for (const text of ["", "destino", "destino@example", "a@example.com, b@example.com", "Nome <a@example.com>", 'a"@example.com']) {
      expect(isAddress(text)).toBe(false);
    }
  });
});
