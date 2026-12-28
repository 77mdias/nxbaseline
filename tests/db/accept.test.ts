import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createAccount, replacePassword } from "@/server/auth";
import { createCode, findCode, type Purpose, spendCode } from "@/server/auth/codes";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { openSession } from "@/server/auth/session";
import type { Tx } from "@/server/db";
import type { Env } from "@/server/env";
import { asAuth } from "./connection";
import { makeAccount, makeArena, makeInvite, makePerson, only, owner, somePhone } from "./fixtures";

/*
 * Accepting an invite is all or nothing: code checked and spent, new password, sessions ended, other codes voided, link
 * and new session use one connection and one transaction, and so does what Better Auth saves by itself.
 */

const env = { BETTER_AUTH_SECRET: "invented-for-tests-invented-for-tests", CHAVE_HASH_V1: "invented-key" } as Env;
const OLD = "senha antiga de teste";
/** Calculated once: the hash itself touches no database, and it is slow on purpose. */
const [OLD_HASH, NEW_HASH] = await Promise.all([hashPassword(OLD), hashPassword("senha nova de teste")]);

type Place = { pid: number; xid: string };
const whereItRuns = async (tx: Tx) =>
  only(await tx.execute<Place>(sql`select pg_backend_pid() as pid, pg_current_xact_id()::text as xid`));

/** The failure has to be the one the test caused, not another that happens to come first. */
async function expectBroken(work: Promise<unknown>, write: string) {
  const error = await work.then(() => undefined, (reason: Error) => reason);
  const table = write === "commit" ? "session:INSERT" : write.split(":", 2).join(":");
  expect((error?.cause as Error | undefined)?.message ?? error?.message).toBe(`falha de teste em ${table}`);
}

let arena: Awaited<ReturnType<typeof makeArena>>;
let pessoa: string;
let invite: string;
beforeEach(async () => {
  arena = await makeArena();
  pessoa = await makePerson(arena, somePhone());
  invite = await makeInvite(arena, pessoa);
});

const breakAt = (tx: Tx, write: string) => tx.execute(sql`select set_config('teste.falhar', ${write}, true)`);
const accept = async (tx: Tx, conta: string) => {
  await tx.execute(sql`select set_config('app.conta_id', ${conta}, true)`);
  return only(await tx.execute<{ papel: string | null }>(sql`select aceitar_convite(${invite}, 'v1', true, null, null) as papel`)).papel;
};

/** Everything the arena keeps about the person: nothing, while nobody accepted. */
async function inArena() {
  const where = [arena.id, pessoa] as const;
  const [found] = await owner`
    select (select count(*)::int from vinculos where arena_id = ${where[0]} and pessoa_id = ${where[1]}) as vinculos,
      (select count(*)::int from logins_telefone where arena_id = ${where[0]} and pessoa_id = ${where[1]}) as telefones,
      (select count(*)::int from aceites where arena_id = ${where[0]} and quem_id = ${where[1]}) as aceites,
      (select count(*)::int from auditoria where arena_id = ${where[0]} and quem_id = ${where[1]}) as auditoria,
      (select count(*)::int from convites where token_hash = ${invite} and aceito_em is null and anulado_em is null) as abertos`;
  return found;
}
const NOT_ACCEPTED = { vinculos: 0, telefones: 0, aceites: 0, auditoria: 0, abertos: 1 };
const ACCEPTED = { vinculos: 1, telefones: 1, aceites: 1, auditoria: 1, abertos: 0 };

/** The transactions that wrote what Better Auth saves about the account. */
const writtenBy = async (conta: string) => {
  const rows = await owner<{ xid: string }[]>`
    select xmin::text as xid from "user" where id = ${conta}
    union select xmin::text from account where "userId" = ${conta}
    union select xmin::text from session where "userId" = ${conta}`;
  return rows.map(({ xid }) => xid);
};

const LINK_WRITES = ["logins_telefone:INSERT", "vinculos:INSERT", "aceites:INSERT", "auditoria:INSERT", "convites:UPDATE"];

describe("an account that already existed", () => {
  let conta: string;
  let code: string;
  let purpose: Purpose;
  let codeId: string;
  let otherCodeId: string;
  let oldSession: string;

  beforeEach(async () => {
    conta = await makeAccount("com e-mail");
    await owner`update account set password = ${OLD_HASH} where "userId" = ${conta}`;
    purpose = ["aceitar_convite", invite, conta];
    await asAuth({}, async (tx) => {
      code = await createCode(tx, env, purpose, conta);
      await createCode(tx, env, ["recuperar", "outra@exemplo.example"], conta);
      oldSession = (await openSession(tx, env, conta)).token;
    });
    codeId = (await asAuth({}, (tx) => findCode(tx, env, purpose, code)))?.id ?? "";
    otherCodeId = only(await owner<{ id: string }[]>`select id from verification where conta_id = ${conta} and id <> ${codeId}`).id;
  });

  const run = (write: string, places: Place[] = []): Promise<string> =>
    asAuth({ arenaId: arena.id }, async (tx) => {
      places.push(await whereItRuns(tx));
      await breakAt(tx, write);
      const found = await findCode(tx, env, purpose, code);
      if (found?.conta_id !== conta) throw new Error("the code should be good");
      await spendCode(tx, found.id);
      await replacePassword(tx, env, conta, NEW_HASH);
      if (!(await accept(tx, conta))) throw new Error("refused");
      const { token } = await openSession(tx, env, conta);
      places.push(await whereItRuns(tx));
      return token;
    });

  async function saved() {
    const [account] = await owner<{ password: string }[]>`select password from account where "userId" = ${conta}`;
    const sessions = await owner<{ token: string }[]>`select token from session where "userId" = ${conta}`;
    const codes = await owner<{ id: string }[]>`select id from verification where conta_id = ${conta} order by id`;
    return { password: account?.password, sessions: sessions.map(({ token }) => token), codes: codes.map(({ id }) => id), arena: await inArena() };
  }

  it("saves everything together, in one connection and one transaction", async () => {
    const places: Place[] = [];
    const token = await run("", places);
    expect(places[1]).toEqual(places[0]);
    expect(await saved()).toEqual({ password: NEW_HASH, sessions: [token], codes: [], arena: ACCEPTED });
    expect(await writtenBy(conta)).toEqual([places[0]?.xid]);
    expect(await verifyPassword(NEW_HASH, OLD)).toBe(false);
  });

  const steps: [step: string, write: () => string][] = [
    ["spending the code", () => `verification:DELETE:${codeId}`],
    ["the new password", () => "account:UPDATE"],
    ["ending a temporary password", () => "user:UPDATE"],
    ["ending the sessions", () => "session:DELETE"],
    ["voiding the other codes", () => `verification:DELETE:${otherCodeId}`],
    ...LINK_WRITES.map((write) => [`accepting, at ${write}`, () => write] as [string, () => string]),
    ["the new session", () => "session:INSERT"],
    ["the commit", () => "commit"],
  ];
  it.each(steps)("a failure in %s leaves everything as it was", async (_step, write) => {
    await expectBroken(run(write()), write());
    expect(await saved()).toEqual({
      password: OLD_HASH,
      sessions: [oldSession],
      codes: [codeId, otherCodeId].toSorted(),
      arena: NOT_ACCEPTED,
    });
    // The same code is still good for another try.
    await run("");
    expect(await inArena()).toEqual(ACCEPTED);
  });
});

describe("a new account with e-mail", () => {
  let email: string;
  let code: string;
  let purpose: Purpose;
  beforeEach(async () => {
    email = `${randomUUID()}@exemplo.example`;
    purpose = ["aceitar_convite", invite, email];
    code = await asAuth({}, (tx) => createCode(tx, env, purpose, null));
  });

  const run = (write: string, places: Place[] = []): Promise<string> =>
    asAuth({ arenaId: arena.id }, async (tx) => {
      places.push(await whereItRuns(tx));
      await breakAt(tx, write);
      const found = await findCode(tx, env, purpose, code);
      if (!found) throw new Error("the code should be good");
      await spendCode(tx, found.id);
      const conta = await createAccount(tx, env, email, NEW_HASH);
      if (!(await accept(tx, conta))) throw new Error("refused");
      await openSession(tx, env, conta);
      places.push(await whereItRuns(tx));
      return conta;
    });

  const accounts = () => owner<{ id: string; confirmed: boolean; sessions: number }[]>`
    select u.id, u."emailVerified" as confirmed, (select count(*)::int from session s where s."userId" = u.id) as sessions
    from "user" u join account a on a."userId" = u.id where u.email = ${email}`;

  it("saves everything together, in one connection and one transaction", async () => {
    const places: Place[] = [];
    const conta = await run("", places);
    expect(places[1]).toEqual(places[0]);
    expect(await writtenBy(conta)).toEqual([places[0]?.xid]);
    expect([...(await accounts())]).toEqual([{ id: conta, confirmed: true, sessions: 1 }]);
    expect(await inArena()).toEqual(ACCEPTED);
    expect(await asAuth({}, (tx) => findCode(tx, env, purpose, code))).toBeUndefined();
  });

  it.each(["verification:DELETE", "user:INSERT", "account:INSERT", ...LINK_WRITES, "session:INSERT", "commit"])(
    "a failure at %s leaves no account, no link, and the code still good",
    async (write) => {
      await expectBroken(run(write), write);
      expect(await owner`select from "user" where email = ${email}`).toHaveLength(0);
      expect(await inArena()).toEqual(NOT_ACCEPTED);
      expect(await asAuth({}, (tx) => findCode(tx, env, purpose, code))).toBeDefined();
      await run("");
      expect(await inArena()).toEqual(ACCEPTED);
    },
  );
});
