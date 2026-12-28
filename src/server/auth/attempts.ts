import { eq, sql } from "drizzle-orm";
import { ATTEMPTS_WINDOW_MINUTES, refusals } from "@/contracts/acesso";
import type { Db, Tx } from "../db";
import { tentativas_login } from "../db/schema";
import type { Env } from "../env";
import { Refusal } from "../refusal";
import { keyedHash } from "./hash";

const PER_TARGET = 5;
const PER_ADDRESS = 20;
const WINDOW = sql.raw(`interval '${ATTEMPTS_WINDOW_MINUTES} minutes'`);

/** `sliding` starts the window again at each error, so that it outlives any code of the same target. */
type Counter = { parts: readonly string[]; max: number; sliding?: boolean };

/** The refusals that mean someone guessed wrong. After any other one, the password or the code was right. */
const WRONG_GUESSES: ReadonlySet<object> = new Set([
  refusals.credencial,
  refusals.credencial_na_arena,
  refusals.codigo,
  refusals.codigo_do_aplicativo,
  refusals.codigo_reserva,
  refusals.senha_atual,
  refusals.senha_do_gestor,
]);

/**
 * What an address counts as. Whoever has an IPv6 connection gets at least a /64, more addresses than anyone could count,
 * so all of them are one. An IPv4 written as IPv6 is the IPv4.
 */
export function networkOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  // The browser rules for an address write every form of it in the same way, with at most one `::`.
  const [start, end] = new URL(`http://[${ip}]`).hostname.slice(1, -1).split("::").map((side) => side.split(":").filter(Boolean)) as [string[], string[]?];
  const groups = end ? [...start, ...Array<string>(8 - start.length - end.length).fill("0"), ...end] : [...start];
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    return groups.slice(6).map((group) => Number.parseInt(group, 16)).flatMap((pair) => [pair >> 8, pair & 255]).join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** Counts one on each, or on none when one of them is full. In the order given, so two requests never wait for each other. */
async function count(db: Db | Tx, env: Env, counters: readonly Counter[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const { parts, max, sliding = false } of counters) {
      const [row] = await tx
        .insert(tentativas_login)
        .values({ chave_hash: keyedHash(env, parts) })
        .onConflictDoUpdate({
          target: tentativas_login.chave_hash,
          set: {
            contagem: sql`case when ${tentativas_login.janela_inicio} <= now() - ${WINDOW} then 1 else ${tentativas_login.contagem} + 1 end`,
            janela_inicio: sql`case when ${sliding} or ${tentativas_login.janela_inicio} <= now() - ${WINDOW} then now() else ${tentativas_login.janela_inicio} end`,
          },
        })
        .returning({ contagem: tentativas_login.contagem });
      if (row && row.contagem > max) {
        // Undone with the rest, so whoever insists while blocked does not wait longer.
        throw new Refusal(refusals.tentativas);
      }
    }
  }).catch(async (error: unknown) => {
    if (!(error instanceof Refusal)) throw error;
    throw new Refusal(refusals.tentativas, await secondsLeft(db, env, counters));
  });
}

/** Until every counter that is full opens again. */
async function secondsLeft(db: Db | Tx, env: Env, counters: readonly Counter[]): Promise<number> {
  let longest = 1;
  for (const { parts, max } of counters) {
    const [row] = await db
      .select({
        contagem: tentativas_login.contagem,
        espera: sql<number>`ceil(extract(epoch from ${tentativas_login.janela_inicio} + ${WINDOW} - now()))::int`,
      })
      .from(tentativas_login)
      .where(eq(tentativas_login.chave_hash, keyedHash(env, parts)));
    if (row && row.contagem >= max) longest = Math.max(longest, row.espera);
  }
  return longest;
}

/** Takes back the one this request counted. */
async function giveBack(db: Db, env: Env, counters: readonly Counter[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const { parts } of counters) {
      const chave = eq(tentativas_login.chave_hash, keyedHash(env, parts));
      await tx.delete(tentativas_login).where(sql`${chave} and ${tentativas_login.contagem} = 1`);
      await tx.update(tentativas_login).set({ contagem: sql`${tentativas_login.contagem} - 1` }).where(chave);
    }
  });
}

/**
 * Lets `run` check a password or a code only while there are tries left: 5 errors for the target, 20 for the address, in
 * 15 minutes. The try is counted before, so many requests at once do not get past, and given back when the guess was right.
 * The target is what was typed, whether or not an account is behind it.
 */
export async function guarded<T>(
  db: Db,
  env: Env,
  target: { parts: readonly string[]; sliding?: boolean },
  ip: string,
  run: () => Promise<T>,
): Promise<T> {
  const counters = [{ ...target, max: PER_TARGET }, { parts: ["erro_ip", networkOf(ip)], max: PER_ADDRESS }];
  await count(db, env, counters);
  let wrong = false;
  try {
    return await run();
  } catch (error) {
    wrong = error instanceof Refusal && WRONG_GUESSES.has(error.erro);
    throw error;
  } finally {
    // What `run` did is already saved: if this fails, one try stays counted, and the answer is still the right one.
    if (!wrong) await giveBack(db, env, counters).catch(() => {});
  }
}

/** Every message that is asked for counts, so nobody can fill the inbox of someone else. In a transaction, only if it is saved. */
export function countMessage(db: Db | Tx, env: Env, targets: readonly (readonly string[])[], ip: string): Promise<void> {
  return count(db, env, [...targets.map((parts) => ({ parts: ["envio", ...parts], max: PER_TARGET })), { parts: ["envio_ip", networkOf(ip)], max: PER_ADDRESS }]);
}
