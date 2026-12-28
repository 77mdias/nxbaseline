import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { experimental_readRawConfig as readRawConfig } from "wrangler";

const SITE = "dist/site";
const DATE_MARK = "[data da publicação]";
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
/** With a handler, Ctrl+C stops wrangler and comes back here, where `finally` erases the configuration. */
const wait = () => {};

export const isAddress = (text: string) => /^[^\s@"'<>(),;:\\]+@[^\s@"'<>(),;:\\]+\.[a-z]{2,}$/i.test(text);

/**
 * Deploys the landing with the recipient fixed in the e-mail binding. The address only exists in a
 * configuration outside the repository, erased even when the deploy fails, and wrangler shows it in
 * its table of bindings, so its output is filtered and its log file is off.
 */
export function publish(recipient: string, dryRun: boolean): void {
  const dir = mkdtempSync(join(tmpdir(), "nxbaseline-site-"));
  for (const signal of SIGNALS) process.on(signal, wait);
  try {
    const { rawConfig } = readRawConfig({ config: "wrangler.site.jsonc" });
    const config = {
      ...rawConfig,
      main: resolve(rawConfig.main ?? ""),
      assets: { ...rawConfig.assets, directory: resolve(SITE) },
      send_email: [{ name: "EMAIL", destination_address: recipient }],
    };
    const file = join(dir, "wrangler.json");
    writeFileSync(file, JSON.stringify(config), { mode: 0o600 });

    const args = ["deploy", "--config", file, ...(dryRun ? ["--dry-run"] : [])];
    const { status, stdout, stderr } = spawnSync(resolve("node_modules/.bin/wrangler"), args, {
      encoding: "utf8",
      stdio: ["inherit", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_WRITE_LOGS: "false", WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
    });
    // Any address, not only this one: when the recipient changes, wrangler may show the previous one too.
    console.log(`${stdout}${stderr}`.replaceAll(/[^\s"'<>(),]+@[^\s"'<>(),]+\.[a-z]{2,}/gi, "(e-mail oculto)"));
    if (status !== 0) throw new Error("o wrangler não terminou. O motivo está logo acima. Se ele pedir login, rode: pnpm exec wrangler login");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    for (const signal of SIGNALS) process.off(signal, wait);
  }
}

/** Built pages that still have the mark the privacy policy carries until someone writes the date of publication. */
export function undatedPages(dir = SITE): string[] {
  return readdirSync(dir).filter((file) => file.endsWith(".html") && readFileSync(join(dir, file), "utf8").includes(DATE_MARK));
}

/** Cloudflare only adds its scripts to pages asked for as a browser does. Measured in 2026-12: `Accept` is what decides. */
const AS_BROWSER = {
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
};

/** What is wrong with a published landing, compared with the files built here. Empty when nothing is. */
export async function siteProblems(origin: string): Promise<string[]> {
  const problems: string[] = [];
  const rule = readFileSync(`${SITE}/_headers`, "utf8").split("\n/")[0] ?? "";
  const headers = [...rule.matchAll(/^ {2}([^:]+): (.+)$/gm)];
  for (const file of readdirSync(SITE).filter((name) => name.endsWith(".html") && name !== "404.html")) {
    const path = file === "index.html" ? "/" : `/${file.slice(0, -".html".length)}`;
    const page = await fetch(origin + path, { headers: AS_BROWSER, redirect: "manual" });
    if (page.status !== 200) problems.push(`${path} respondeu ${page.status}, e não 200`);
    for (const [, name = "", value] of headers) {
      if (page.headers.get(name) !== value) problems.push(`${path} está sem o cabeçalho ${name} esperado`);
    }
    const html = await page.text();
    for (const [, src = ""] of html.matchAll(/<script[^>]*\ssrc=["']?([^"'\s>]+)/gi)) {
      if (new URL(src, origin).origin !== new URL(origin).origin) problems.push(`${path} carrega script de outro endereço: ${src}`);
    }
    if (html !== readFileSync(`${SITE}/${file}`, "utf8")) {
      problems.push(`${path} chega diferente do arquivo publicado: algum recurso da Cloudflare está mexendo na página`);
    }
  }
  const health = await fetch(`${origin}/api/saude`);
  // The 404 page of the files answers 404 too: only the Worker answers in JSON.
  if (health.status !== 404 || !health.headers.get("Content-Type")?.startsWith("application/json")) {
    problems.push(`/api/saude respondeu ${health.status}, e não o 404 da API`);
  }
  return problems;
}

/** Files skip the Worker, so only a rule of the zone can send plain http to https. */
export async function redirectsToHttps(host: string): Promise<boolean> {
  const path = `${host}/privacidade?teste=1`;
  const response = await fetch(`http://${path}`, { redirect: "manual" });
  return response.status === 308 && response.headers.get("Location") === `https://${path}`;
}
