import { createHash, randomInt, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, expect } from "vitest";
import type { ArenaRole } from "@/contracts/acesso";
import type { Tx } from "@/server/db";
import { asAuth, ownerUrl } from "./connection";

/** Prepares and checks as the owner. What is being proved always runs as nx_app or nx_auth. */
export const owner = postgres(ownerUrl, { max: 4, onnotice: () => {} });
afterAll(() => owner.end());

export const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
export const somePhone = () => `+55119${randomInt(10_000_000, 99_999_999)}`;

type Id = { id: string };

/** The row a query must return. */
export function only<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) throw new Error(`expected one row, got ${rows.length}`);
  return row;
}

export async function makeArena(): Promise<Id & { slug: string }> {
  const slug = `arena-${randomUUID().slice(0, 8)}`;
  const { id: organizacao_id } = only(
    await owner<Id[]>`insert into organizacoes (nome, plano, limite_unidades) values ('Organização', 'pro', 1) returning id`,
  );
  const { id } = only(await owner<Id[]>`insert into arenas ${owner({ organizacao_id, nome: "Arena de Teste", slug })} returning id`);
  return { id, slug };
}

export async function makeAccount(kind: "com e-mail" | "sem e-mail"): Promise<string> {
  const id = randomUUID();
  const confirmed = kind === "com e-mail";
  const email = `${id}${confirmed ? "@exemplo.example" : "@sem-email.invalid"}`;
  await owner`insert into "user" ${owner({ id, email, emailVerified: confirmed })}`;
  await owner`insert into account ${owner({ userId: id, accountId: id, providerId: "credential", password: "hash antigo" })}`;
  return id;
}

export async function makeNexaAccount(): Promise<string> {
  const id = await makeAccount("com e-mail");
  await owner`update "user" set admin_nexa = true where id = ${id}`;
  return id;
}

export async function makePerson(arena: Id, telefone_contato: string | null = null): Promise<string> {
  const person = { arena_id: arena.id, nome: "Pessoa de Teste", telefone_contato, maior_de_idade: true };
  return only(await owner<Id[]>`insert into pessoas ${owner(person)} returning id`).id;
}

export async function makeLink(arena: Id, pessoa_id: string, conta_id: string, papel: ArenaRole, situacao = "ativo"): Promise<void> {
  await owner`insert into vinculos ${owner({ arena_id: arena.id, pessoa_id, conta_id, papel, situacao })}`;
}

/** A new person of the arena, already with access. */
export async function makeMember(arena: Id, papel: ArenaRole, conta?: string, telefone?: string): Promise<{ pessoa: string; conta: string }> {
  const pessoa = await makePerson(arena, telefone ?? null);
  const account = conta ?? (await makeAccount("com e-mail"));
  await makeLink(arena, pessoa, account, papel);
  if (telefone) await owner`insert into logins_telefone ${owner({ arena_id: arena.id, pessoa_id: pessoa, conta_id: account, telefone })}`;
  return { pessoa, conta: account };
}

export async function makeInvite(
  arena: Id,
  pessoa_id: string,
  papel: ArenaRole = "aluno",
  more: { criado_em?: Date; expira_em?: Date; anulado_em?: Date; aceito_em?: Date } = {},
): Promise<string> {
  const token_hash = hashOf(randomUUID());
  const invite = { arena_id: arena.id, pessoa_id, papel, token_hash, canal: "enviado_pelo_sistema", expira_em: new Date(Date.now() + 60_000), ...more };
  await owner`insert into convites ${owner(invite)}`;
  return token_hash;
}

/** Runs `second` while the transaction of `first` is still open, and lets `first` finish only once `second` waits for it. */
export async function overlap<T>(first: (tx: Tx) => Promise<T>, second: (tx: Tx) => Promise<T>, context: [object, object], connect = asAuth) {
  const held = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const one = connect(context[0], async (tx) => {
    const result = await first(tx);
    started.resolve();
    await held.promise;
    return result;
  });
  // `one` is here too: if it fails, there is nothing to wait for.
  await Promise.race([started.promise, one]);
  let pid = 0;
  const two = connect(context[1], async (tx) => {
    pid = only(await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)).pid;
    return second(tx);
  });
  const waiting = async () => (await owner`select from pg_stat_activity where pid = ${pid} and wait_event_type = 'Lock'`).length > 0;
  try {
    await expect.poll(waiting, { timeout: 3000 }).toBe(true);
  } finally {
    held.resolve();
  }
  return Promise.allSettled([one, two]);
}
