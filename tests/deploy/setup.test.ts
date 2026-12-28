import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import postgres from "postgres";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { unstable_readConfig as readConfig } from "wrangler";
import { openRoles } from "../../db/seed/index.ts";
import { type Outside, setup } from "../../scripts/setup";
import { createDatabase, dropDatabase } from "../db/scratch";

const name = `nx_setup_${process.pid}`;
const dir = mkdtempSync(`${tmpdir()}/setup-`);
const file = `${dir}/wrangler.jsonc`;
let owner = "";
let sql: postgres.Sql;

beforeAll(async () => {
  cpSync("wrangler.jsonc", file);
  owner = await createDatabase(name);
  sql = postgres(owner, { max: 1, onnotice: () => {} });
});
afterAll(async () => {
  // Development uses the same roles, whose passwords the setup changes.
  await openRoles(sql);
  await sql.end();
  await dropDatabase(name);
  rmSync(dir, { recursive: true });
});

const TOKEN = "token-que-nao-pode-aparecer";
const PEOPLE = ["socia+nexa@example.com", "socio@nexa.example", "socia+gestora@example.com", "socio@example.com"];
const twice = (emails: string[]) => emails.flatMap((email) => [email, email]);

const list = (secrets: Map<string, string>) => JSON.stringify([...secrets.keys()].map((secret) => ({ name: secret })));

/** Neon, Cloudflare and GitHub, with what each one keeps. */
function world() {
  const state = { projects: [] as object[], hyperdrives: [] as object[], queues: [] as object[], branches: [] as object[] };
  const worker = new Map<string, string>();
  const github = new Map<string, string>();
  /** What was created or changed, and everything a person or another program could read. */
  const changes: string[] = [];
  const visible: string[] = [];
  const bodies: object[] = [];
  let answers: string[] = [];
  let hasPassword = false;

  const tools: Outside = {
    neon: (...args) => {
      visible.push(args.join(" "));
      if (args[0] === "connection-string") return `${owner}\n`;
      if (args[1] === "list") return JSON.stringify({ projects: state.projects });
      if (args[1] === "create") {
        changes.push(`neon ${args[3]}`);
        state.projects.push({ id: "projeto-1", name: args[3] });
        return "{}";
      }
      changes.push(`neon ${args[1]} ${args[2]}`);
      if (hasPassword) return JSON.stringify({ password: `senha-do-painel-${args[2]}` });
      hasPassword = true;
      throw new Error("ERROR: cannot update password for role without password");
    },
    wrangler: (args, input) => {
      visible.push(args.join(" "));
      if (args[1] === "list" && worker.size === 0) throw new Error('Worker "nxbaseline-hml" not found.');
      if (args[1] === "list") return list(worker);
      changes.push(`worker ${args[2]}`);
      worker.set(args[2] ?? "", input ?? "");
      return "";
    },
    gh: (args, input) => {
      visible.push(args.join(" "));
      if (args[0] === "repo") return JSON.stringify({ nameWithOwner: "dono/projeto" });
      if (args[1] === "list") return list(github);
      if (args[1] === "set") {
        changes.push(`github ${args[2]}`);
        github.set(args[2] ?? "", input ?? "");
        return "";
      }
      if (args.includes("POST")) state.branches.push(JSON.parse(input ?? "") as object);
      if (args.includes("--method")) changes.push(`github ${args[2]} ${args[3]}`);
      return JSON.stringify({ branch_policies: state.branches });
    },
    cloudflare: async (method, path, body) => {
      visible.push(`${method} ${path}`);
      if (path === "/accounts") return [{ id: "conta-1" }];
      const kept = path.includes("/queues") ? state.queues : state.hyperdrives;
      if (method === "GET") return kept;
      changes.push(`cloudflare ${String(body?.name ?? body?.queue_name)}`);
      bodies.push(body ?? {});
      const made = { ...body, id: String(kept.length + 1).repeat(32) };
      kept.push(made);
      return made;
    },
    ask: async () => answers.shift() ?? "",
    confirm: async () => answers.shift() ?? "",
  };

  async function attempt(typed: string[], only?: string): Promise<string> {
    answers = typed;
    changes.length = 0;
    const log = vi.spyOn(console, "log").mockImplementation((text: string) => void visible.push(text));
    const outcome = await setup("homologacao", only, tools, file).then(() => "ok", (error: Error) => error.message);
    log.mockRestore();
    visible.push(outcome);
    expect(answers).toEqual([]);
    for (const hidden of [owner, "senha-do-painel", TOKEN, ...PEOPLE, ...worker.values()]) expect(visible.join("\n")).not.toContain(hidden);
    return outcome;
  }
  return { attempt, changes, bodies, worker, github, state };
}

it("creates everything once, shows no secret, and can run again", async () => {
  const { attempt, changes, bodies, worker, github, state } = world();

  expect(await attempt(["não"])).toContain("Nada foi criado");
  expect(changes).toEqual([]);

  // Someone stops halfway, with two accounts that would be the same one.
  expect(await attempt(["SIM", ...twice([PEOPLE[0] ?? "", PEOPLE[0] ?? "", PEOPLE[2] ?? "", PEOPLE[3] ?? ""]), ""])).toContain("um endereço diferente");
  expect(changes).toEqual([
    "neon nxbaseline-hml",
    "neon reset-password nx_app",
    "neon reset-password nx_app",
    "cloudflare nxbaseline-hml-nx-app",
    "neon reset-password nx_auth",
    "cloudflare nxbaseline-hml-nx-auth",
    "cloudflare nxbaseline-hml-tarefas",
    "cloudflare nxbaseline-hml-tarefas-falhas",
    "worker BETTER_AUTH_SECRET",
    "worker CHAVE_HASH_V1",
  ]);
  const { hostname, port } = new URL(owner);
  expect(bodies.slice(0, 2)).toMatchObject(
    ["nx_app", "nx_auth"].map((user) => ({
      origin: { host: hostname, port: Number(port), database: name, user, password: `senha-do-painel-${user}` },
      caching: { disabled: true },
    })),
  );

  const before = new Map(worker);
  expect(await attempt(["SIM", ...twice(PEOPLE), "", TOKEN])).toBe("ok");
  expect(changes).toEqual([
    "worker EMAIL_PERMITIDOS",
    "github PUT repos/dono/projeto/environments/homologacao",
    "github POST repos/dono/projeto/environments/homologacao/deployment-branch-policies",
    "github DATABASE_URL_OWNER",
    "github CLOUDFLARE_ACCOUNT_ID",
    "github CLOUDFLARE_API_TOKEN",
  ]);
  expect(Object.fromEntries(worker)).toEqual({ ...Object.fromEntries(before), EMAIL_PERMITIDOS: PEOPLE.join(",") });
  expect(new Set(worker.values()).size).toBe(3);
  expect(Object.fromEntries(github)).toEqual({ DATABASE_URL_OWNER: owner, CLOUDFLARE_ACCOUNT_ID: "conta-1", CLOUDFLARE_API_TOKEN: TOKEN });
  expect(state.branches).toEqual([{ name: "main", type: "branch" }]);
  const nexa = await sql<{ email: string }[]>`select email from "user" where admin_nexa order by email`;
  expect(nexa.map(({ email }) => email)).toEqual(PEOPLE.slice(0, 2).toSorted());

  // Ready for the deploy, and production is still closed.
  const ids = (env: string) => readConfig({ config: file, env }).hyperdrive.map(({ id }) => id);
  expect(ids("homologacao")).toEqual(["1".repeat(32), "2".repeat(32)]);
  expect(ids("producao")).toEqual(["PENDENTE", "PENDENTE"]);
  expect(readFileSync(file, "utf8").split("\n")).toHaveLength(readFileSync("wrangler.jsonc", "utf8").split("\n").length);

  expect(await attempt(["SIM"])).toBe("ok");
  expect(changes).toEqual(["github PUT repos/dono/projeto/environments/homologacao", "github DATABASE_URL_OWNER", "github CLOUDFLARE_ACCOUNT_ID"]);

  // Later, the manager of an arena comes in. Typing it wrong asks again.
  const manager = "gestor@arena.example";
  expect(await attempt([...twice(PEOPLE), "gestor", manager, "gestor@arena.exemplo", manager, manager], "emails")).toBe("ok");
  expect(changes).toEqual(["worker EMAIL_PERMITIDOS"]);
  expect(worker.get("EMAIL_PERMITIDOS")).toBe([...PEOPLE, manager].join(","));
}, 60_000);
