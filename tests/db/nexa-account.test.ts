import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { markNexaAccount } from "../../scripts/nexa-account";
import { ownerUrl } from "./connection";
import { makeAccount, makeArena, makeMember, only, owner } from "./fixtures";

const stateOf = async (email: string) =>
  only(await owner`
    select "emailVerified" as confirmado, admin_nexa, trocar_senha, "twoFactorEnabled" as segundo_fator,
      (select json_agg(password) from account where "userId" = u.id) as senhas,
      (select count(*)::int from session where "userId" = u.id) as sessoes,
      (select count(*)::int from verification where conta_id = u.id) as codigos,
      (select count(*)::int from "twoFactor" where "userId" = u.id) as fatores
    from "user" u where email = ${email}`);

const CLEAN = { confirmado: true, admin_nexa: true, trocar_senha: false, segundo_fator: false, senhas: [null], sessoes: 0, codigos: 0, fatores: 0 };

it("creates an account with a confirmed e-mail and no password, once", async () => {
  const email = `${randomUUID()}@nexa.example`;
  expect(await markNexaAccount(ownerUrl, email)).toBe("criada");
  expect(await stateOf(email)).toEqual(CLEAN);
  // The password the person made since then is not lost if someone runs it again.
  await owner`update account set password = 'nova' where "userId" = (select id from "user" where email = ${email})`;
  expect(await markNexaAccount(ownerUrl, email)).toBe("já era");
  expect(await stateOf(email)).toEqual({ ...CLEAN, senhas: ["nova"] });
});

it("marks an account that was there, and nothing that opened it before still does", async () => {
  // Someone signed up with the e-mail of the other, who never confirmed it.
  const id = await makeAccount("com e-mail");
  const email = `${id}@exemplo.example`;
  await owner`insert into session ("userId", token, "expiresAt") values (${id}, ${randomUUID()}, now() + interval '1 day')`;
  await owner`insert into verification (identifier, value, "expiresAt", conta_id) values ('x', 'y', now() + interval '1 day', ${id})`;
  await owner`insert into "twoFactor" ("userId", secret, "backupCodes") values (${id}, 'x', 'y')`;
  await owner`update "user" set "twoFactorEnabled" = true where id = ${id}`;
  expect(await markNexaAccount(ownerUrl, email)).toBe("marcada");
  expect(await stateOf(email)).toEqual(CLEAN);
});

it("takes the same e-mail with another suffix as another account", async () => {
  const name = randomUUID();
  const { pessoa, conta } = await makeMember(await makeArena(), "gestor");
  await owner`update "user" set email = ${`${name}+gestora@exemplo.example`} where id = ${conta}`;
  expect(await markNexaAccount(ownerUrl, `${name}+nexa@exemplo.example`)).toBe("criada");
  expect(await markNexaAccount(ownerUrl, `${name}@exemplo.example`)).toBe("criada");
  expect(await stateOf(`${name}+gestora@exemplo.example`)).toMatchObject({ admin_nexa: false });
  expect(await owner`select from vinculos where pessoa_id = ${pessoa} and conta_id = ${conta}`).toHaveLength(1);
});

it("refuses an account of someone of an arena, and changes nothing", async () => {
  const { conta } = await makeMember(await makeArena(), "gestor");
  const email = `${conta}@exemplo.example`;
  await expect(markNexaAccount(ownerUrl, email)).rejects.toThrow("Conta da Nexa fica fora das arenas");
  expect(await stateOf(email)).toMatchObject({ admin_nexa: false, senhas: ["hash antigo"] });
});

/** Runs a command in a terminal, which is where typed keys would show, and types each answer after its question. */
function inTerminal(command: string[], env: NodeJS.ProcessEnv, answers: [question: string, answer: string][]): Promise<string> {
  const child = spawn("python3", ["-c", "import pty, sys; pty.spawn(sys.argv[1:])", ...command], { env });
  const left = [...answers];
  let shown = "";
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", () => resolve(shown));
    child.stdout.on("data", (chunk) => {
      shown += chunk;
      const [question = "", answer] = left[0] ?? [];
      if (!answer || !shown.includes(question)) return;
      left.shift();
      child.stdin.write(`${answer}\r`);
    });
  });
}

it("asks for the e-mail without showing it, and never takes it from a command", async () => {
  const email = `${randomUUID()}@nexa.example`;
  const env = { ...process.env, DATABASE_URL_OWNER: ownerUrl };
  const shown = await inTerminal(["node", "scripts/nexa-account.ts"], env, [
    ["E-mail da pessoa da Nexa", email.toUpperCase()],
    ["o mesmo e-mail de novo", email],
  ]);
  expect(shown).toContain("Conta da Nexa criada.");
  expect(shown.toLowerCase()).not.toContain(email);
  expect(await stateOf(email)).toEqual(CLEAN);

  const piped = spawnSync("node", ["scripts/nexa-account.ts", email], { env, encoding: "utf8", input: email });
  expect(piped.status).toBe(1);
  expect(piped.stderr).toContain("rode em um terminal");
  expect(piped.stdout + piped.stderr).not.toContain(email);
}, 30_000);
