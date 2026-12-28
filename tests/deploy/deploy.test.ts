import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { migrationVersions } from "../../db/migrations";
import { openRoles } from "../../db/seed/index.ts";
import { deploy, type Outside } from "../../scripts/deploy";
import { setThrowawayPasswords } from "../../scripts/role-passwords";
import { createDatabase, dropDatabase } from "../db/scratch";

/** What must never show up: the parts of the address of the owner. */
const OWNER = "dono_de_prova";
const PASSWORD = "senha-que-nao-pode-aparecer";
const PREVIOUS = "11111111-1111-4111-8111-111111111111";
const PUBLISHED = "22222222-2222-4222-8222-222222222222";
const HOSTS = ["app.example.com", "nexa.example.com"];

const root = postgres(process.env.DATABASE_URL_OWNER ?? "", { max: 1, onnotice: () => {} });
const names = { ready: `nx_deploy_${process.pid}`, empty: `nx_deploy_vazio_${process.pid}` };
const urls = { ready: "", empty: "" };
let ready: postgres.Sql;
let empty: postgres.Sql;

/** Like the owner Neon gives: no superuser, but with BYPASSRLS, and allowed to manage the roles of the app. */
beforeAll(async () => {
  await root.unsafe(`create role ${OWNER} login createrole bypassrls password '${PASSWORD}'`);
  await root.unsafe(`grant nx_app, nx_auth, nx_nexa to ${OWNER} with admin option, inherit false, set false`);
  for (const which of ["ready", "empty"] as const) {
    const url = new URL(await createDatabase(names[which]));
    await root.unsafe(`alter database ${names[which]} owner to ${OWNER}`);
    url.username = OWNER;
    url.password = PASSWORD;
    urls[which] = url.href;
  }
  ready = postgres(urls.ready, { max: 1, onnotice: () => {} });
  empty = postgres(urls.empty, { max: 1, onnotice: () => {} });
  await attempt({ owner: urls.ready });
}, 60_000);

afterAll(async () => {
  await Promise.all([ready?.end(), empty?.end()]);
  for (const name of Object.values(names)) await dropDatabase(name);
  await root.unsafe(`drop owned by ${OWNER}`);
  await root.unsafe(`drop role ${OWNER}`);
  await root.end();
}, 60_000);

const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true });
});

/** The real migrations and one more. */
function withMigration(sql: string): string {
  const dir = mkdtempSync(`${tmpdir()}/migrations-`);
  temporary.push(dir);
  cpSync("db/migrations", dir, { recursive: true });
  writeFileSync(`${dir}/20990101000000_prova.sql`, `-- migrate:up\n${sql}\n-- migrate:down\n`);
  return dir;
}

/** A build with only these files. */
function withBuild(files: Record<string, string>): string {
  const dir = mkdtempSync(`${tmpdir()}/build-`);
  temporary.push(dir);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(`${dir}/${file}`), { recursive: true });
    writeFileSync(`${dir}/${file}`, content);
  }
  return dir;
}

const config = {
  targetEnvironment: "homologacao",
  name: "app-de-prova",
  routes: HOSTS.map((pattern) => ({ pattern, custom_domain: true })),
  hyperdrive: ["DB_APP", "DB_AUTH"].map((binding) => ({ binding, id: "0".repeat(32) })),
  secrets: { required: ["BETTER_AUTH_SECRET", "CHAVE_HASH_V1"] },
  vars: { APP_URL: "https://app.example.com", NEXA_URL: "https://nexa.example.com" } as Record<string, string | undefined>,
};

type World = {
  /** Null while the Worker does not exist. */
  secrets?: string[] | null;
  /** Answers of `wrangler deploy` and `wrangler rollback`. */
  deploys?: boolean;
  goesBack?: boolean;
  /** Status of each answer of /api/saude by the new version, for each host. The last one repeats. */
  health?: Record<string, number[]>;
  /** How many times the version before still answers after the deploy. It is healthy. */
  late?: number;
};

/** Doubles of Cloudflare: a list of what was asked of wrangler, and the seconds the deploy waited. */
function cloudflare({ secrets = config.secrets.required, deploys = true, goesBack = true, health = {}, late = 0 }: World) {
  const calls: string[] = [];
  let waited = 0;
  let onAir = PREVIOUS;
  const seen = new Map<string, number>();
  const outside: Outside = {
    wrangler: (...args) => {
      calls.push(args.join(" "));
      // The words of wrangler 4.176, which leave out the code of the API.
      if (args[0] === "secret" && !secrets) return { ok: false, stdout: "", stderr: `✘ [ERROR] Worker "${config.name}" not found.` };
      if (args[0] === "secret" && secrets) return { ok: true, stdout: JSON.stringify(secrets.map((name) => ({ name }))), stderr: "" };
      if (args[0] === "deployments") {
        return { ok: true, stdout: JSON.stringify({ versions: [{ version_id: onAir, percentage: 100 }] }), stderr: "" };
      }
      const ok = args[0] === "rollback" ? goesBack : deploys;
      if (ok && args.join(" ") === "deploy") onAir = PUBLISHED;
      return { ok, stdout: `wrangler ${args[0]} by pessoa@example.com`, stderr: "" };
    },
    get: async (url, version) => {
      const { host, pathname } = new URL(url);
      if (pathname === "/api/vivo") return Response.json({ vivo: true });
      const times = seen.get(host) ?? 0;
      seen.set(host, times + 1);
      const old = times < late;
      // As the route does: another version says no.
      if (version !== undefined && version !== (old ? PREVIOUS : PUBLISHED)) return Response.json({ erro: {} }, { status: 503 });
      const statuses = old ? [200] : (health[host] ?? [200]);
      const status = statuses[Math.min(times, statuses.length - 1)] ?? 200;
      if (status === 0) throw new TypeError("fetch failed");
      return Response.json(status === 200 ? { banco: true } : { erro: {} }, { status });
    },
    wait: async (seconds) => void (waited += seconds),
  };
  return { outside, calls, waited: () => waited };
}

type Attempt = { owner?: string; publish?: boolean; migrations?: string; build?: string; config?: Parameters<typeof deploy>[0]["config"] };

/** Runs a deploy and returns what happened. Whatever it was, no part of the address of the database may show. */
async function attempt({ owner = urls.ready, publish = true, ...target }: Attempt = {}, world: World = {}) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const { outside, calls, waited } = cloudflare(world);
  let error = "";
  await deploy({ config, owner, publish, build: "public", ...target }, outside).catch((thrown: Error) => (error = thrown.message));
  const output = log.mock.calls.join("\n");
  log.mockRestore();
  for (const hidden of [OWNER, PASSWORD, "127.0.0.1", "postgres://", "pessoa@example.com"]) expect(output + error).not.toContain(hidden);
  return { error, output, calls, waited: waited() };
}

const VERSION = `deployments status --json --name ${config.name}`;
const CHECKS = [`secret list --format json --name ${config.name}`, VERSION];
const applied = async (sql: postgres.Sql) => (await sql<{ version: string }[]>`select version from schema_migrations order by 1`).map(({ version }) => version);

describe("a deploy that goes well", () => {
  it("migrates, checks the database, publishes and waits for a steady 200 of every address", async () => {
    const { error, output, calls, waited } = await attempt({}, { health: { [HOSTS[1] ?? ""]: [0, 503, 200, 503, 200] } });
    expect(error).toBe("");
    expect(calls).toEqual([...CHECKS, "deploy", VERSION]);
    // Four bad or lonely answers, and then three good ones in a row.
    expect(waited).toBe(7 * 5);
    expect(output).toContain("Saúde: certa | sem resposta\nSaúde: certa | 503\nSaúde: certa | certa");
    expect(output).toContain("No ar e com saúde: app.example.com, nexa.example.com");
    expect(await applied(ready)).toEqual(migrationVersions());
  });

  it("even if the version before still answers for a minute", async () => {
    const { error, waited } = await attempt({}, { late: 12 });
    expect(error).toBe("");
    expect(waited).toBe(15 * 5);
  });
});

describe("the code stays as it was", () => {
  it("when a migration breaks, and nothing of it stays in the database", async () => {
    const before = await applied(ready);
    const migrations = withMigration("create table sobra (id int);\nselect 'valor-de-alguem'::uuid;");
    const { error, output, calls } = await attempt({ migrations });
    expect(error).toContain("a migration falhou");
    expect(calls).toEqual(CHECKS);
    // Says where it broke, and not with which value.
    expect(output).toContain('invalid input syntax for type uuid: "…"');
    expect(output).not.toContain("valor-de-alguem");
    expect(await applied(ready)).toEqual(before);
    expect((await ready`select to_regclass('sobra') as sobra`)[0]?.sobra).toBeNull();
  });

  it("when a migration erases something without approval, before reaching the database", async () => {
    const { error, calls } = await attempt({ migrations: withMigration("drop table convites;") });
    expect(error).toContain('sem a linha "-- destrutiva: aprovada": 20990101000000_prova.sql');
    expect(calls).toEqual([]);
    expect(await applied(ready)).not.toContain("20990101000000");
  });

  it.each([
    ["does not exist", null, "BETTER_AUTH_SECRET, CHAVE_HASH_V1"],
    ["misses a secret", ["BETTER_AUTH_SECRET"], "CHAVE_HASH_V1"],
  ])("when the Worker %s, before reaching the database", async (_case, secrets, missing) => {
    const { error, calls } = await attempt({ owner: urls.empty }, { secrets });
    expect(error).toContain(`falta gravar no Worker app-de-prova: ${missing}. Rode: pnpm exec wrangler secret put`);
    expect(calls).toEqual(CHECKS.slice(0, 1));
    expect((await empty`select to_regclass('schema_migrations') as tabela`)[0]?.tabela).toBeNull();
  });

  const production = { ...config, targetEnvironment: "producao" };

  const DRAFT_VERSION = 'a versão que termina em "-rascunho" pela definitiva';
  const NO_DATE = '"[data da publicação]" pela data em que o texto passa a valer';
  // A-63, A-71 and A-84.
  it.each([
    ["the contact, on the server", "server/ssr/entrar.js", 'const contato="[contato a confirmar]"', '"[contato a confirmar]" pelo contato de verdade'],
    ["the contact, in the browser", "client/_next/static/entrar.js", "children:`[contato a confirmar]`", '"[contato a confirmar]" pelo contato de verdade'],
    ["the version of the terms", "server/index.js", 'const versao="rascunho-1"', "os Termos de Uso em rascunho pelos definitivos"],
    ["another version of them", "server/index.js", "aceitar(`rascunho 2027`)", "os Termos de Uso em rascunho pelos definitivos"],
    ["the page of the terms", "client/_next/static/termos.js", 'children:"Isto é um rascunho. O texto', "os Termos de Uso em rascunho pelos definitivos"],
    ["the page, with the letters escaped", "client/_next/static/termos.js", String.raw`"Isto \xE9 um rascunho."`, "os Termos de Uso em rascunho pelos definitivos"],
    ["a version that ends as one", "server/index.js", 'const versao="exemplo-2027-01-v3-rascunho"', DRAFT_VERSION],
    ["that version in the middle of a sentence", "client/_next/static/exemplo.js", "children:`Versão exemplo-2027-01-v3-rascunho, vigente desde`", DRAFT_VERSION],
    ["the date", "server/ssr/exemplo.js", 'children:["Vigente desde ","[data da publicação]"]', NO_DATE],
    ["the date, with the letters escaped", "client/_next/static/exemplo.js", String.raw`"[data da publica\xE7\xE3o]"`, NO_DATE],
    ["the date, escaped the other way", "server/index.js", String.raw`"[data da publica\u00E7\u00E3o]"`, NO_DATE],
  ])("when the build for production still has a draft: %s", async (_case, file, content, missing) => {
    const build = withBuild({ "server/index.js": "export {}", [file]: content });
    const before = await applied(empty).catch(() => "none");
    const { error, calls } = await attempt({ config: production, owner: urls.empty, build });
    expect(error).toBe(`falta trocar ${missing}. O banco e o Worker não foram tocados.`);
    expect([calls, await applied(empty).catch(() => "none")]).toEqual([[], before]);

    const warned = expect.stringContaining(`Aviso: falta trocar ${missing}`);
    const rehearsal = await attempt({ config: production, build, publish: false });
    expect([rehearsal.error, rehearsal.output]).toEqual(["", warned]);
    const staging = await attempt({ build });
    expect([staging.error, staging.output]).toEqual(["", warned]);
  });

  it("but not for a source map, or for the word in the middle of a text", async () => {
    const build = withBuild({ "server/index.js": 'const texto="Salvo como rascunho"', "server/index.js.map": '"rascunho-1" [contato a confirmar]' });
    const { error, output } = await attempt({ config: production, build });
    expect([error, output]).toEqual(["", expect.not.stringContaining("Aviso")]);
  });

  it.each([
    ["APP_URL", undefined],
    ["NEXA_URL", ""],
    ["APP_URL", "http://app.example.com"],
    ["NEXA_URL", "https://nexa.example.com/"],
    ["APP_URL", "https://outro.example.com"],
    ["APP_URL", "https://app.example.com.br"],
  ])("when %s is %j, which is not a declared address", async (name, value) => {
    const { error, calls } = await attempt({ config: { ...config, vars: { ...config.vars, [name]: value } } });
    expect(error).toContain(`${name} precisa ser https:// com um endereço de "routes" deste ambiente, sem barra no fim`);
    expect(calls).toEqual([]);
  });

  it("when production has the list of addresses of staging", async () => {
    const { error, calls } = await attempt({}, { secrets: [...config.secrets.required, "EMAIL_PERMITIDOS"] });
    expect(error).toContain("tem EMAIL_PERMITIDOS, que só existe em homologação");
    expect(calls).toEqual(CHECKS.slice(0, 1));
  });

  it("when staging does not have it", async () => {
    const staging = { ...config, secrets: { required: [...config.secrets.required, "EMAIL_PERMITIDOS"] } };
    const { error } = await attempt({ config: staging }, { secrets: config.secrets.required });
    expect(error).toContain("falta gravar no Worker app-de-prova: EMAIL_PERMITIDOS");
  });

  it("while the environment has no Hyperdrive in wrangler.jsonc", async () => {
    const hyperdrive = config.hyperdrive.map(({ binding }) => ({ binding, id: "PENDENTE" }));
    const { error, calls } = await attempt({ config: { ...config, hyperdrive } });
    expect(error).toBe("falta em wrangler.jsonc o id do Hyperdrive de DB_APP e DB_AUTH.");
    expect(calls).toEqual([]);
  });

  it("when the database does not answer or refuses the password", async () => {
    const wrong = new URL(urls.ready);
    wrong.password = "outra-senha-que-nao-pode-aparecer";
    const nowhere = new URL(urls.ready);
    nowhere.port = "1";
    for (const { href } of [wrong, nowhere]) {
      const { error, output, calls } = await attempt({ owner: href });
      expect(error).toContain("a migration falhou");
      expect(output).not.toContain("outra-senha");
      expect(calls).toEqual(CHECKS);
    }
  });
});

describe("a database too open stops the deploy", () => {
  /** Each one is something done by hand after the migrations, and how to undo it. */
  const defects: [name: string, spoil: string, repair: string, violation: string][] = [
    [
      "TEMP",
      `grant temporary on database ${names.ready} to nx_app`,
      `revoke temporary on database ${names.ready} from nx_app`,
      "nx_app: pode criar no banco, nem que seja temporário",
    ],
    [
      "CREATE",
      "grant create on schema public to nx_auth",
      "revoke create on schema public from nx_auth",
      "nx_auth: pode criar no banco, nem que seja temporário",
    ],
    ["BYPASSRLS", "alter role nx_auth bypassrls", "alter role nx_auth nobypassrls", "nx_auth: papel do app ignora a RLS"],
    ["a sign-in for nx_nexa", "alter role nx_nexa login", "alter role nx_nexa nologin", "nx_nexa: pode fazer login"],
    ["superuser", "alter role nx_app superuser", "alter role nx_app nosuperuser", "nx_app: papel do app ignora a RLS"],
    ["another role", "grant pg_read_all_data to nx_app", "revoke pg_read_all_data from nx_app", "nx_app: faz parte de outro papel"],
    [
      "a table of the app role",
      "alter table tentativas_login owner to nx_auth",
      `alter table tentativas_login owner to ${OWNER}`,
      "tentativas_login: pertence a nx_auth",
    ],
    [
      "the path of a function",
      "alter function arena_por_slug(text) set search_path = ''",
      "alter function arena_por_slug(text) set search_path = pg_catalog, pg_temp",
      "arena_por_slug(text): sem search_path = pg_catalog, pg_temp",
    ],
    [
      "one more role in execute",
      "grant execute on function listar_arenas() to nx_app",
      "revoke execute on function listar_arenas() from nx_app",
      "listar_arenas(): nx_app pode executar",
    ],
    [
      "RLS that is not forced",
      "alter table pessoas no force row level security",
      "alter table pessoas force row level security",
      "pessoas: tem arena_id sem RLS forçada",
    ],
    ["an owner without BYPASSRLS", `alter role ${OWNER} nobypassrls`, `alter role ${OWNER} bypassrls`, "dono do banco: sem BYPASSRLS"],
  ];

  it.each(defects)("%s", async (_name, spoil, repair, violation) => {
    // As a superuser, inside this database: some of these the owner cannot even do.
    const url = new URL(process.env.DATABASE_URL_OWNER ?? "");
    url.pathname = `/${names.ready}`;
    const superuser = postgres(url.href, { max: 1, onnotice: () => {} });
    try {
      await superuser.unsafe(spoil);
      const { error, calls } = await attempt();
      expect(error).toContain("o banco está aberto demais, e o Worker não foi tocado");
      expect(error).toContain(violation);
      expect(calls).toEqual(CHECKS);
    } finally {
      await superuser.unsafe(repair);
      await superuser.end();
    }
  });

  it("and the deploy goes on once each one is undone", async () => expect((await attempt()).error).toBe(""));
});

const rollback = (problem: string) => `rollback ${PREVIOUS} --name ${config.name} --yes --message ${problem}`;

describe("a bad version goes away", () => {
  // Seen on Cloudflare: for more than 30 seconds the healthy version before answered in the place of a broken one.
  it("and the good answers of the version before do not save it", async () => {
    const health = Object.fromEntries(HOSTS.map((host) => [host, [500]]));
    const { error, calls } = await attempt({}, { late: 8, health });
    expect(calls).toEqual([...CHECKS, "deploy", VERSION, rollback("/api/saude não respondeu 200")]);
    expect(error).toContain("voltou para a versão que estava no ar");
  });

  it("when one of the addresses never answers 200", async () => {
    const { error, calls, waited } = await attempt({}, { health: { [HOSTS[1] ?? ""]: [200, 200, 503] } });
    expect(calls).toEqual([...CHECKS, "deploy", VERSION, rollback("/api/saude não respondeu 200")]);
    expect(error).toBe(`/api/saude não respondeu 200. O Worker voltou para a versão que estava no ar, ${PREVIOUS}.`);
    // With the app already on air, a broken version stays for two minutes at most.
    expect(waited).toBe(120);
  });

  it("when wrangler fails, which may be after the upload", async () => {
    const { error, calls } = await attempt({}, { deploys: false });
    expect(calls).toEqual([...CHECKS, "deploy", rollback("o wrangler não terminou")]);
    expect(error).toContain("voltou para a versão que estava no ar");
  });

  it("and says loudly when it could not go back", async () => {
    const { error } = await attempt({}, { health: { [HOSTS[0] ?? ""]: [500] }, goesBack: false });
    expect(error).toContain("O ROLLBACK FALHOU");
    expect(error).toContain(`pnpm exec wrangler rollback ${PREVIOUS} --name app-de-prova`);
  });
});

const contents = (sql: postgres.Sql) =>
  sql`select oid::regclass::text as name, relacl::text as access from pg_class where relnamespace = 'public'::regnamespace
      union all select oid::regprocedure::text, proacl::text from pg_proc where pronamespace = 'public'::regnamespace order by 1`;

describe("a rehearsal", () => {
  // On this server the roles came before the migrations, so the empty database is still open to them.
  it.each([
    ["empty", "que a publicação repete depois das migrations que faltam:\n  nx_app: pode criar no banco"],
    ["ready", "Conferência do banco: certa."],
  ] as const)("writes and publishes nothing, with the database %s", async (which, check) => {
    const sql = { ready, empty }[which];
    const before = await contents(sql);
    const { error, output, calls } = await attempt({
      owner: urls[which],
      publish: false,
      migrations: withMigration("create table nova (id uuid primary key);"),
    });
    expect(error).toBe("");
    expect(calls).toEqual([...CHECKS, "deploy --dry-run"]);
    expect(output).toContain("[ ] 20990101000000_prova.sql");
    expect(output).toContain(check);
    expect(output).toContain("https://app.example.com/api/saude");
    expect(await contents(sql)).toEqual(before);
  });
});

/** With the password of development. */
async function signIn(role: string): Promise<string> {
  const url = new URL(urls.ready);
  url.username = role;
  url.password = role;
  const client = postgres(url.href, { max: 1 });
  return client`select 1`.then(() => "in", ({ code }) => code).finally(() => client.end());
}

it("cuts the passwords of the two roles", async () => {
  expect(await Promise.all(["nx_app", "nx_auth"].map(signIn))).toEqual(["in", "in"]);
  try {
    await setThrowawayPasswords(urls.ready);
    expect(await Promise.all(["nx_app", "nx_auth"].map(signIn))).toEqual(["28P01", "28P01"]);
  } finally {
    // Development uses the same roles.
    await openRoles(root);
  }
});
