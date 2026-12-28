/**
 * Publishes the landing, by hand, from an up-to-date `main`:
 *   pnpm site:deploy                      asks for the e-mail that receives the requests, or reads DEMO_EMAIL_TO
 *   pnpm site:deploy --dry-run [page...]  same steps from any branch, without publishing or asking for the e-mail
 */
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { isAddress, publish, redirectsToHttps, siteProblems, undatedPages } from "./site-publish.ts";

const HOST = "nxbaseline.wdias.tech";
const NO_REDIRECT = `http://${HOST} não redireciona para https com o código 308.
  Falta a Redirect Rule no painel da Cloudflare: README, seção "Publicar a landing", passo 1.`;
const GO_BACK = `Esta publicação NÃO está pronta. Corrija e rode de novo, ou volte atrás:
  pnpm site:rollback    volta para a versão anterior
  Se foi a primeira publicação, não há versão anterior: tire o domínio do ar pelo painel
  (Workers & Pages > nxbaseline > Settings > Domains & Routes > ${HOST} > Delete).`;

const [flag, ...pages] = process.argv.slice(2);
const dryRun = flag === "--dry-run";
const run = (command: string, ...args: string[]) => execFileSync(command, args, { stdio: "inherit" });
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

function requireCleanMain(): void {
  if (git("status", "--porcelain")) throw new Error("há arquivos alterados e não salvos no git.");
  if (git("branch", "--show-current") !== "main") throw new Error("a publicação sai só da main. Rode: git switch main");
  git("fetch", "--quiet", "origin", "main");
  if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) {
    throw new Error("a main desta pasta está diferente da do GitHub. Rode: git pull");
  }
}

async function askRecipient(): Promise<string> {
  if (!process.stdin.isTTY) throw new Error("sem terminal para perguntar o e-mail: defina DEMO_EMAIL_TO.");
  // In a terminal, readline is what echoes the keys: writing nowhere hides them.
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = createInterface({ input: process.stdin, output: hidden, terminal: true });
  terminal.once("SIGINT", () => process.exit(130));
  const ask = async (question: string) => {
    process.stdout.write(question);
    const answer = await terminal.question("");
    process.stdout.write("\n");
    return answer.trim();
  };
  try {
    const first = await ask("E-mail que recebe os pedidos (nada aparece enquanto você digita): ");
    if (first !== (await ask("Digite o mesmo e-mail de novo: "))) throw new Error("os dois e-mails são diferentes.");
    return first;
  } finally {
    terminal.close();
  }
}

/** The first deploy creates the certificate and the address, which takes a while. */
async function checkLive(): Promise<void> {
  console.log("Conferindo no ar. Na primeira vez pode levar alguns minutos.");
  let problems: string[] = [];
  for (let tries = 0; tries < 20; tries++) {
    if (tries > 0) await sleep(15_000);
    problems = await siteProblems(`https://${HOST}`).catch((error: Error) => [`o site não respondeu: ${error.message}`]);
    if (problems.length === 0) break;
  }
  if (!(await redirectsToHttps(HOST).catch(() => false))) problems.push(NO_REDIRECT);
  if (problems.length > 0) throw new Error(`${problems.join("\n- ")}\n\n${GO_BACK}`);
}

let outcome = "Nada foi publicado";
try {
  if (flag !== undefined && !dryRun) throw new Error("uso: pnpm site:deploy [--dry-run [página...]]");
  const given = process.env.DEMO_EMAIL_TO;
  // No other process needs it.
  delete process.env.DEMO_EMAIL_TO;

  if (!dryRun) requireCleanMain();
  if (await redirectsToHttps(HOST).catch(() => false)) console.log("Redirecionamento de http para https: certo.");
  else if (dryRun) console.warn(`Aviso: ${NO_REDIRECT}`);
  else throw new Error(NO_REDIRECT);

  const recipient = given ?? (dryRun ? "ninguem@example.com" : await askRecipient());
  if (!isAddress(recipient)) throw new Error("o e-mail de destino não tem formato de e-mail.");

  for (const check of ["lint", "typecheck", "test"]) run("pnpm", check);
  run("pnpm", "site:build", ...pages);
  const undated = undatedPages();
  if (undated.length > 0) {
    const problem = `falta a data em ${undated.join(", ")}: o texto "[data da publicação]" ainda está na página.
  Troque pela data de hoje no texto da página, em src/app, mescle na main e rode de novo.`;
    if (!dryRun) throw new Error(problem);
    console.warn(`Aviso: ${problem}`);
  }
  run("pnpm", "test:build");

  if (!dryRun) {
    // Again: the tests and the build take long enough for something to change.
    requireCleanMain();
    outcome = "A publicação parou no meio";
  }
  publish(recipient, dryRun);

  if (dryRun) console.log("Ensaio terminado: nada foi publicado.");
  else {
    outcome = "Publicado, mas com problema";
    await checkLive();
    console.log(`No ar e conferido: https://${HOST}`);
  }
} catch (error) {
  console.error(`\n${outcome}:\n- ${(error as Error).message}`);
  process.exitCode = 1;
}
