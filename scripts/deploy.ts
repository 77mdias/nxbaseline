/**
 * Publishes the app to one environment. The workflow `deploy` runs it, after building for that environment:
 *   CLOUDFLARE_ENV=homologacao pnpm build
 *   pnpm app:deploy homologacao               rehearsal: writes nothing in the database and publishes nothing
 *   pnpm app:deploy homologacao --publicar
 * The database comes before the code, so a migration that fails leaves the published version as it was. The log of
 * the workflow is public: nothing here may print the address of the database, nor what is stored in it.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";
import { catalogViolations } from "../db/catalog.ts";
import { unapprovedMigrations } from "../db/migrations.ts";
import { hideAddress, ownerUrl } from "../db/owner.ts";

/** The part this file reads of the configuration the build writes, already of one environment. */
type Config = {
  targetEnvironment?: string;
  name?: string;
  routes?: (string | { pattern: string })[];
  hyperdrive: { binding: string; id?: string }[];
  secrets?: { required?: string[] };
  vars?: Record<string, unknown>;
};
type Target = { config: Config; owner: string; publish: boolean; migrations?: string; build?: string };
type Result = { ok: boolean; stdout: string; stderr: string };

/** What stands for a text nobody wrote yet, as it gets to the build, and what has to change. */
const DRAFTS: [mark: RegExp, change: string][] = [
  [/\[contato a confirmar\]/, '"[contato a confirmar]" pelo contato de verdade'],
  // The version each person accepts, and the page that shows the text.
  [/["'`]rascunho|Isto (?:é|\\xe9|\\u00e9) um rascunho/i, "os Termos de Uso em rascunho pelos definitivos"],
  // Also in the middle of a sentence, where the page says which version it is.
  [/-rascunho\b/i, 'a versão que termina em "-rascunho" pela definitiva'],
  [/\[data da publica(?:çã|\\xe7\\xe3|\\u00e7\\u00e3)o\]/i, '"[data da publicação]" pela data em que o texto passa a valer'],
];
const SECONDS_BETWEEN_CHECKS = 5;
/** One good answer may come from the only place that has the new version so far. */
const CHECKS_IN_A_ROW = 3;

export function run(command: string, args: string[], env: Record<string, string | undefined>): Result {
  const { status, stdout, stderr } = spawnSync(resolve("node_modules/.bin", command), args, {
    encoding: "utf8",
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  return { ok: status === 0, stdout: stdout ?? "", stderr: stderr ?? "" };
}

/** What is outside this machine and the database. The tests put doubles here. */
const outside = {
  // Its log file would keep what is hidden from the screen.
  wrangler: (...args: string[]) =>
    run("wrangler", args, { WRANGLER_WRITE_LOGS: "false", WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" }),
  get: (url: string, version?: string) =>
    fetch(url, { headers: version ? { "X-Versao": version } : {}, redirect: "manual", signal: AbortSignal.timeout(10_000) }),
  wait: (seconds: number): Promise<unknown> => sleep(seconds * 1000),
};
export type Outside = typeof outside;

/** The configuration `pnpm build` left for wrangler, which has to be of the environment asked for. */
export function builtConfig(environment: string): Config {
  let config: Config | undefined;
  try {
    const { configPath } = JSON.parse(readFileSync(".wrangler/deploy/config.json", "utf8")) as { configPath: string };
    config = JSON.parse(readFileSync(resolve(".wrangler/deploy", configPath), "utf8")) as Config;
  } catch {
    // Told apart below: there is no build.
  }
  if (config?.targetEnvironment !== environment) {
    throw new Error(`o build não é de ${environment}. Rode: CLOUDFLARE_ENV=${environment} pnpm build`);
  }
  return config;
}

export async function deploy(target: Target, { wrangler, get, wait }: Outside = outside): Promise<void> {
  const { config, owner, publish, migrations = "db/migrations", build = "dist" } = target;
  const { name = "" } = config;
  const hosts = (config.routes ?? []).map((route) => (typeof route === "string" ? route : route.pattern));
  const clean = (text: string) =>
    hideAddress(text, owner).replaceAll(/[^\s"'<>(),]+@[^\s"'<>(),]+\.[a-z]{2,}/gi, "(e-mail oculto)").trim();

  // ---- Before touching anything ----
  const withoutId = config.hyperdrive.filter(({ id }) => !/^[0-9a-f]{32}$/.test(id ?? "")).map(({ binding }) => binding);
  if (withoutId.length > 0) throw new Error(`falta em wrangler.jsonc o id do Hyperdrive de ${withoutId.join(" e ")}.`);

  const unapproved = unapprovedMigrations(migrations);
  if (unapproved.length > 0) {
    throw new Error(`apaga, renomeia ou troca tipo sem a linha "-- destrutiva: aprovada": ${unapproved.join(", ")}.`);
  }

  // The links in messages: one that leads nowhere, or to plain http, would only show up in the inbox of someone.
  for (const variable of ["APP_URL", "NEXA_URL"]) {
    const value = config.vars?.[variable];
    if (!hosts.some((host) => value === `https://${host}`)) {
      throw new Error(`${variable} precisa ser https:// com um endereço de "routes" deste ambiente, sem barra no fim. Está: ${JSON.stringify(value) ?? "vazio"}.`);
    }
  }

  // In what is ready, server and browser, because that is what people get. Source maps repeat the code and its comments.
  const built = readdirSync(build, { recursive: true, encoding: "utf8", withFileTypes: true })
    .filter((file) => file.isFile() && /\.(?:m?js|html|json|txt|rsc)$/.test(file.name))
    .map((file) => readFileSync(resolve(file.parentPath, file.name), "utf8"));
  const changes = DRAFTS.filter(([mark]) => built.some((text) => mark.test(text))).map(([, change]) => change);
  if (changes.length > 0) {
    const problem = `falta trocar ${changes.join(" e ")}.`;
    if (publish && config.targetEnvironment === "producao") throw new Error(`${problem} O banco e o Worker não foram tocados.`);
    console.log(`Aviso: ${problem} Assim, a publicação em produção é recusada.`);
  }

  // `rollback`, `deployments` and `secret` do not read the configuration of the build: without the name, they would
  // reach the Worker of development.
  const read = (...args: string[]): unknown => {
    const { ok, stdout, stderr } = wrangler(...args, "--name", name);
    // A Worker that does not exist, as `secret` and `deployments` say it: the first secret creates it.
    if (!ok && /Worker "[^"]*" not found|\[code: 10007\]/.test(`${stdout}${stderr}`)) return undefined;
    if (!ok) throw new Error(`a Cloudflare não respondeu a "wrangler ${args.join(" ")}":\n${clean(`${stdout}${stderr}`)}`);
    return JSON.parse(stdout);
  };
  const saved = new Set(((read("secret", "list", "--format", "json") ?? []) as { name: string }[]).map((secret) => secret.name));
  const missing = (config.secrets?.required ?? []).filter((secret) => !saved.has(secret));
  if (missing.length > 0) {
    throw new Error(`falta gravar no Worker ${name}: ${missing.join(", ")}. Rode: pnpm exec wrangler secret put <nome> --name ${name}`);
  }
  // Staging only writes to a list of addresses. In production, the list would leave people without their code.
  if (saved.has("EMAIL_PERMITIDOS") && !config.secrets?.required?.includes("EMAIL_PERMITIDOS")) {
    throw new Error(`o Worker ${name} tem EMAIL_PERMITIDOS, que só existe em homologação. Tire com: pnpm exec wrangler secret delete`);
  }
  const versionOnAir = () => {
    const status = read("deployments", "status", "--json") as { versions: { version_id: string }[] } | undefined;
    return status?.versions[0]?.version_id;
  };
  const previous = versionOnAir();
  if (!previous) throw new Error(`o Worker ${name} não tem versão no ar para onde voltar se algo der errado.`);

  // ---- Database ----
  console.log(publish ? "Migrations:" : "Migrations, sem aplicar nenhuma ([ ] é a que falta):");
  const migrated = run("dbmate", ["--env", "DATABASE_URL_OWNER", "--migrations-dir", migrations, "--no-dump-schema", publish ? "up" : "status"], {
    DATABASE_URL_OWNER: owner,
    CLOUDFLARE_API_TOKEN: undefined,
  });
  // Postgres quotes names and values alike, and a value may be of someone.
  console.log(clean(`${migrated.stdout}${migrated.stderr}`).replaceAll(/"[^"]*"/g, '"…"'));
  if (!migrated.ok) throw new Error("a migration falhou. O código que estava no ar continua, e o Worker não foi tocado.");

  const violations = await checkDatabase(owner);
  const list = violations.join("\n  ");
  // Only in a rehearsal is there still something to apply, and it may be what puts the database right.
  if (/^\[ \]/m.test(migrated.stdout) && list) {
    console.log(`Conferência do banco, que a publicação repete depois das migrations que faltam:\n  ${list}`);
  } else if (list) {
    throw new Error(`o banco está aberto demais, e o Worker não foi tocado:\n  ${list}`);
  } else console.log("Conferência do banco: certa.");

  // ---- Code ----
  // The first time, the certificate of the address takes some minutes. Later, the new version took up to a minute to
  // answer everywhere, and a broken one should not stay much longer than that.
  const answered = await Promise.all(hosts.map((host) => get(`https://${host}/api/vivo`).then(({ ok }) => ok, () => false)));
  const checks = (answered.every(Boolean) ? 120 : 300) / SECONDS_BETWEEN_CHECKS;

  const published = wrangler("deploy", ...(publish ? [] : ["--dry-run"]));
  console.log(clean(`${published.stdout}${published.stderr}`));
  if (!publish) {
    if (!published.ok) throw new Error("o wrangler recusou a publicação. O motivo está logo acima.");
    console.log(`Na publicação: aplicar o que falta no banco, conferir de novo, publicar ${name} e esperar 200 de`);
    console.log(`${hosts.map((host) => `https://${host}/api/saude`).join(" e ")}. Sem isso, voltar para a versão ${previous}.`);
    return;
  }

  /** What is wrong with what was just published, or nothing. */
  const problemNow = async (): Promise<string | undefined> => {
    if (!published.ok) return "o wrangler não terminou";
    const version = versionOnAir();
    if (version === previous) return "a versão nova não entrou no ar";
    const healthOf = async (host: string) => {
      const answer = await get(`https://${host}/api/saude`, version);
      if (answer.status !== 200) return String(answer.status);
      return ((await answer.json()) as { banco?: boolean }).banco === true ? "certa" : "200 de outra página";
    };
    let inARow = 0;
    for (let check = 0; check < checks; check++) {
      await wait(SECONDS_BETWEEN_CHECKS);
      const health = await Promise.all(hosts.map((host) => healthOf(host).catch(() => "sem resposta")));
      console.log(`Saúde: ${health.join(" | ")}`);
      inARow = health.every((answer) => answer === "certa") ? inARow + 1 : 0;
      if (inARow === CHECKS_IN_A_ROW) return undefined;
    }
    return "/api/saude não respondeu 200";
  };
  // Whatever stops the check, even Cloudflare not saying which version is on air, sends it back.
  const problem = await problemNow().catch((error: Error) => error.message.split("\n")[0] ?? "");
  if (problem === undefined) {
    console.log(`No ar e com saúde: ${hosts.join(", ")}`);
    return;
  }

  // Also when wrangler failed: it may have stopped after the upload. By id, because without one it goes back from the
  // last version, and running it twice would undo it. The database stays: the code before works with one ahead of it.
  const back = wrangler("rollback", previous, "--name", name, "--yes", "--message", problem);
  if (back.ok) throw new Error(`${problem}. O Worker voltou para a versão que estava no ar, ${previous}.`);
  console.log(clean(`${back.stdout}${back.stderr}`));
  throw new Error(`${problem}, e O ROLLBACK FALHOU: a versão com problema pode estar no ar. Rode agora:
  pnpm exec wrangler rollback ${previous} --name ${name}`);
}

export async function checkDatabase(owner: string): Promise<string[]> {
  const client = postgres(owner, { max: 1, connect_timeout: 30, onnotice: () => {} });
  try {
    return await catalogViolations(client, "public");
  } catch (error) {
    // Its message may quote the address, so it goes no further.
    // oxlint-disable-next-line eslint/preserve-caught-error
    throw new Error(`a conferência não conseguiu ler o banco (${(error as { code?: string }).code ?? "sem código"}).`);
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  const [environment = "", flag] = process.argv.slice(2);
  const publish = flag === "--publicar";
  try {
    if (!environment || (flag !== undefined && !publish)) throw new Error("uso: pnpm app:deploy <homologacao|producao> [--publicar]");
    const absent = ["DATABASE_URL_OWNER", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"].filter((name) => !process.env[name]);
    if (absent.length > 0) throw new Error(`falta definir no ambiente ${environment}: ${absent.join(", ")}.`);
    if (publish && process.env.GITHUB_REF !== "refs/heads/main") {
      throw new Error("só publica pelo workflow deploy, na main. Daqui, só o ensaio.");
    }
    const owner = ownerUrl();
    // Only dbmate and the check get it.
    delete process.env.DATABASE_URL_OWNER;
    await deploy({ config: builtConfig(environment), owner, publish });
    console.log(publish ? "Publicado." : "Ensaio terminado: nada foi gravado nem publicado.");
  } catch (error) {
    console.error(`\nParou:\n- ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
