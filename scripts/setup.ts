/**
 * Creates what an environment needs, on the machine of whoever runs the accounts:
 *   pnpm app:setup homologacao            creates what is missing; running it again changes nothing that is there
 *   pnpm app:setup homologacao emails     asks again who may get e-mail
 * No password, token or address shows on the screen, goes in a command or stays in a file: they pass from one service
 * to the other in memory or through the standard input.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { unstable_readConfig as readConfig } from "wrangler";
import { ownerUrl } from "../db/owner.ts";
import { askHidden } from "./ask.ts";
import { checkDatabase, run } from "./deploy.ts";
import { markNexaAccount } from "./nexa-account.ts";
import { setThrowawayPasswords } from "./role-passwords.ts";
import { isAddress } from "./site-publish.ts";

type Json = Record<string, unknown>;

/** Runs a program and returns what it wrote. A value that nobody may see goes in `input`, never in `args`. */
function program(command: string, args: string[], input?: string): string {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: "utf8", input: input ?? "" });
  if (status === 0) return stdout;
  const said = `${stderr || stdout || error?.message}`.replaceAll(/postgres(ql)?:\/\/\S+/g, "(conexão)").trim().slice(0, 600);
  throw new Error(`"${command} ${args.slice(0, 3).join(" ")}" não funcionou:\n  ${said}`);
}

let token = "";
/** What is outside this machine and the database. The tests put doubles here. */
const outside = {
  // Pinned, like every dependency. It signs in once, in the browser: npx neon@9.22.2 login
  neon: (...args: string[]) => program("npx", ["--yes", "neon@9.22.2", ...args]),
  gh: (args: string[], input?: string) => program("gh", args, input),
  wrangler: (args: string[], input?: string) => program("node_modules/.bin/wrangler", args, input),
  /** `wrangler hyperdrive create` takes the password in the command, where any program of the machine reads it. */
  cloudflare: async (method: "GET" | "POST", path: string, body?: Json, by?: string): Promise<unknown> => {
    token ||= program("node_modules/.bin/wrangler", ["auth", "token"]).trim().split("\n").at(-1) ?? "";
    const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: { Authorization: `Bearer ${by ?? token}`, "Content-Type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
    });
    const { success, result, errors } = (await response.json()) as { success: boolean; result: unknown; errors?: { message: string }[] };
    if (!success) throw new Error(`a Cloudflare recusou ${method} ${path.split("/").slice(3).join("/")}: ${errors?.map(({ message }) => message).join("; ")}`);
    return result;
  },
  ask: askHidden,
  confirm: async (question: string) => {
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await terminal.question(question);
    terminal.close();
    return answer.trim();
  },
};
export type Outside = typeof outside;

async function askTwice(ask: Outside["ask"], question: string, optional = false): Promise<string> {
  for (;;) {
    const first = (await ask(`${question}: `)).toLowerCase();
    if (first === "" && optional) return "";
    if (!isAddress(first)) console.log("  Isto não tem formato de e-mail. De novo.");
    else if (first === (await ask("  o mesmo e-mail de novo: ")).toLowerCase()) return first;
    else console.log("  Os dois são diferentes. De novo.");
  }
}

/** Who tests, by role. Nexa stays out of the arenas, so the two accounts of each partner have different addresses. */
async function askTesters(ask: Outside["ask"]): Promise<{ nexa: string[]; all: string[] }> {
  console.log(`
Quem pode receber e-mail em homologação. Nada aparece enquanto você digita.
Serve o mesmo Gmail com sufixo, como nome+nexa@gmail.com e nome+gestor@gmail.com: para o sistema são duas contas.`);
  const nexa = [await askTwice(ask, "Sócio 1, conta da Nexa"), await askTwice(ask, "Sócio 2, conta da Nexa")];
  const managers = [
    await askTwice(ask, "Sócio 1, conta de gestor"),
    await askTwice(ask, "Sócio 2, conta de gestor"),
    await askTwice(ask, "Gestor de uma arena (Enter para deixar para depois que os dois sócios fizerem o caminho inteiro)", true),
  ].filter(Boolean);
  const all = [...nexa, ...managers];
  if (new Set(all).size !== all.length) throw new Error("cada conta precisa de um endereço diferente. Rode de novo.");
  return { nexa, all };
}

const step = (text: string) => console.log(`\n${text}`);

/** Puts the id in the environment of `wrangler.jsonc`, and leaves the rest of the file, with its comments, as it is. */
export function withHyperdrive(text: string, environment: string, binding: string, id: string): string {
  const start = text.indexOf(`"${environment}": {`);
  const line = new RegExp(`(\\{ "binding": "${binding}", "id": ")[^"]*(")`);
  if (start < 0 || !line.test(text.slice(start))) throw new Error(`não achei ${binding} de ${environment} em wrangler.jsonc.`);
  return text.slice(0, start) + text.slice(start).replace(line, `$1${id}$2`);
}

export async function setup(environment: string, only: string | undefined, tools: Outside = outside, file = "wrangler.jsonc"): Promise<void> {
  const { neon, gh, wrangler, cloudflare, ask, confirm } = tools;
  const { name = "", hyperdrive, queues, secrets } = readConfig({ config: file, env: environment }, { hideWarnings: true });
  const neonJson = (...args: string[]) => JSON.parse(neon(...args, "--output", "json")) as unknown;

  // ---- Is everyone signed in? ----
  const listed = neonJson("projects", "list") as { projects?: { id: string; name: string }[] } | { id: string; name: string }[];
  const projects = Array.isArray(listed) ? listed : (listed.projects ?? []);
  const accounts = (await cloudflare("GET", "/accounts")) as { id: string }[];
  const [account] = accounts;
  if (!account || accounts.length > 1) throw new Error("o wrangler precisa estar em uma conta só da Cloudflare. Rode: pnpm exec wrangler login");
  const inAccount = (path: string) => `/accounts/${account.id}${path}`;
  const repo = (JSON.parse(gh(["repo", "view", "--json", "nameWithOwner"])) as { nameWithOwner: string }).nameWithOwner;

  if (only === undefined) {
    const answer = await confirm(`Vou criar o que faltar de ${environment}: projeto ${name} no Neon, com o banco; dois Hyperdrives e duas filas na
Cloudflare; os segredos do Worker; e o ambiente ${environment} em ${repo}, com três segredos.
No plano gratuito do Neon e no plano pago do Workers, nada disso cobra a mais.
Digite SIM para seguir: `);
    if (answer !== "SIM") throw new Error("sem a confirmação. Nada foi criado.");
  }

  // ---- Database ----
  let project = projects.find((one) => one.name === name);
  if (!project && only === undefined) {
    neon("projects", "create", "--name", name, "--region-id", "aws-sa-east-1", "--pg-version", "18", "--no-secrets", "--output", "json");
    const after = neonJson("projects", "list") as typeof listed;
    project = (Array.isArray(after) ? after : (after.projects ?? [])).find((one) => one.name === name);
  }
  if (!project) throw new Error(`o projeto ${name} não existe no Neon.`);
  const { id } = project;
  const given = neon("connection-string", "--project-id", id, "--database-name", "neondb", "--role-name", "neondb_owner").trim();
  // Neon gives "require", which accepts any certificate.
  const owner = ownerUrl(given.replace("sslmode=require", "sslmode=verify-full"));

  const saved = new Set<string>();
  try {
    for (const secret of JSON.parse(wrangler(["secret", "list", "--name", name, "--format", "json"])) as { name: string }[]) saved.add(secret.name);
  } catch (error) {
    // The Worker does not exist yet, and the first secret creates it.
    if (!/not found|10007/.test((error as Error).message)) throw error;
  }
  const save = (secret: string, value: string) => wrangler(["secret", "put", secret, "--name", name], value);

  if (only === undefined) {
    step(`1. Banco ${name}, no Neon`);
    const migrated = run("dbmate", ["--env", "DATABASE_URL_OWNER", "--migrations-dir", "db/migrations", "--no-dump-schema", "up"], { DATABASE_URL_OWNER: owner });
    if (!migrated.ok) throw new Error("as migrations não terminaram.");
    const violations = await checkDatabase(owner);
    if (violations.length > 0) throw new Error(`a conferência do banco falhou:\n  ${violations.join("\n  ")}`);
    console.log("  Migrations aplicadas e conferência certa.");

    step("2. Hyperdrives, na Cloudflare, sem cache");
    const configs = (await cloudflare("GET", inAccount("/hyperdrive/configs"))) as { id: string; name: string }[];
    for (const { binding } of hyperdrive) {
      const role = binding === "DB_APP" ? "nx_app" : "nx_auth";
      const wanted = `${name}-${role.replace("_", "-")}`;
      let config = configs.find((one) => one.name === wanted);
      if (!config) {
        const reset = () => {
          const made = neonJson("roles", "reset-password", role, "--project-id", id) as { password?: string };
          if (!made.password) throw new Error(`o Neon não devolveu a senha nova de ${role}.`);
          return made.password;
        };
        let password: string;
        try {
          password = reset();
        } catch (error) {
          // Neon only makes a password for a role that already has some.
          if (!(error as Error).message.includes("role without password")) throw error;
          await setThrowawayPasswords(owner);
          password = reset();
        }
        const { hostname, port, pathname } = new URL(owner);
        const origin = { scheme: "postgres", host: hostname, port: Number(port || 5432), database: pathname.slice(1), user: role, password };
        config = (await cloudflare("POST", inAccount("/hyperdrive/configs"), { name: wanted, origin, caching: { disabled: true } })) as { id: string; name: string };
      }
      writeFileSync(file, withHyperdrive(readFileSync(file, "utf8"), environment, binding, config.id));
      console.log(`  ${wanted}: pronto, com o id em ${file}.`);
    }

    step("3. Filas, na Cloudflare");
    const existing = (await cloudflare("GET", inAccount("/queues?per_page=100"))) as { queue_name: string }[];
    const wanted = (queues.consumers ?? []).flatMap((consumer) => [consumer.queue, "dead_letter_queue" in consumer ? consumer.dead_letter_queue : undefined]);
    for (const queue of wanted) {
      if (!queue) continue;
      if (!existing.some(({ queue_name }) => queue_name === queue)) await cloudflare("POST", inAccount("/queues"), { queue_name: queue });
      console.log(`  ${queue}: pronta.`);
    }

    step(`4. Segredos do Worker ${name}`);
    for (const secret of (secrets?.required ?? []).filter((one) => one !== "EMAIL_PERMITIDOS")) {
      // Never made again: a new one ends every session, or loses the count of the attempts.
      if (!saved.has(secret)) save(secret, randomBytes(32).toString("base64"));
      console.log(`  ${secret}: guardado.`);
    }
  }

  if (secrets?.required?.includes("EMAIL_PERMITIDOS") && (only === "emails" || !saved.has("EMAIL_PERMITIDOS"))) {
    const { nexa, all } = await askTesters(ask);
    for (const email of nexa) await markNexaAccount(owner, email);
    // Last: while it is missing, the deploy refuses, and running this again asks for everything.
    save("EMAIL_PERMITIDOS", all.join(","));
    console.log(`  EMAIL_PERMITIDOS: guardado, com ${all.length} endereços. As duas contas da Nexa já estão no banco, sem senha.`);
  }
  if (only !== undefined) return;

  step(`5. Ambiente ${environment}, no GitHub, só para a main`);
  const at = `repos/${repo}/environments/${environment}`;
  gh(["api", "--method", "PUT", at, "--input", "-"], JSON.stringify({ deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } }));
  const policies = (JSON.parse(gh(["api", `${at}/deployment-branch-policies`])) as { branch_policies: { name: string }[] }).branch_policies;
  if (!policies.some((policy) => policy.name === "main")) {
    gh(["api", "--method", "POST", `${at}/deployment-branch-policies`, "--input", "-"], JSON.stringify({ name: "main", type: "branch" }));
  }
  const kept = (JSON.parse(gh(["secret", "list", "--env", environment, "--json", "name"])) as { name: string }[]).map((secret) => secret.name);
  gh(["secret", "set", "DATABASE_URL_OWNER", "--env", environment], owner);
  gh(["secret", "set", "CLOUDFLARE_ACCOUNT_ID", "--env", environment], account.id);
  if (!kept.includes("CLOUDFLARE_API_TOKEN")) {
    const pasted = await ask("  Cole o token da Cloudflare criado para o deploy (nada aparece): ");
    // Whoever cannot even list the Workers cannot publish one.
    await cloudflare("GET", inAccount("/workers/scripts"), undefined, pasted);
    gh(["secret", "set", "CLOUDFLARE_API_TOKEN", "--env", environment], pasted);
  }
  console.log("  Ambiente e três segredos: prontos.");
  console.log(`\nPronto. Falta pôr os dois ids na main: git diff ${file} mostra só essas duas linhas. Abra um PR com elas.`);
}

if (import.meta.main) {
  const [environment, only] = process.argv.slice(2);
  try {
    if (environment === "producao") throw new Error("a produção espera o contrato e o Neon pago. O passo a passo dela está no manual de operação.");
    if (environment !== "homologacao" || (only !== undefined && only !== "emails")) throw new Error("uso: pnpm app:setup homologacao [emails]");
    await setup(environment, only);
  } catch (error) {
    // An error of the database may quote a command or an address: only its code shows.
    const { code, message } = error as { code?: string; message: string };
    console.error(`\nParou:\n- ${code ? `o banco recusou (${code}).` : message}\nRode de novo quando quiser: o que já existe não é refeito.`);
    process.exitCode = 1;
  }
}
