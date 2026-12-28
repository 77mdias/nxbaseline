import { randomInt } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { CODE_MINUTES } from "@/contracts/acesso";
import type { Tx } from "../db";
import { verification } from "../db/schema";
import type { Env } from "../env";
import { keyedHash } from "./hash";

/**
 * What a code is good for. The e-mail and the invite are part of the purpose, so a code never works for another one,
 * and neither them nor the code are readable in the database.
 */
export type Purpose =
  | readonly ["recuperar", email: string]
  | readonly ["confirmar_email", contaId: string, email: string]
  | readonly ["aceitar_convite", tokenHash: string, emailOrContaId: string];

/**
 * Voids the one before. The lock puts two requests at the same moment in line: without it, neither sees the code of the
 * other, and both would be good. `contaId` is null only for the invite of who has no account yet: there is nothing to point to.
 */
export async function createCode(tx: Tx, env: Env, purpose: Purpose, contaId: string | null): Promise<string> {
  const identifier = keyedHash(env, purpose);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${identifier}, 0))`);
  await tx.delete(verification).where(eq(verification.identifier, identifier));
  await tx.insert(verification).values({
    identifier,
    value: keyedHash(env, [...purpose, code]),
    expiresAt: sql`now() + make_interval(mins => ${CODE_MINUTES})`,
    conta_id: contaId,
  });
  return code;
}

/** It stays good until `spendCode`, so a refusal about something else does not cost the person another message. */
export async function findCode(tx: Tx, env: Env, purpose: Purpose, typed: string): Promise<{ id: string; conta_id: string | null } | undefined> {
  const [found] = await tx
    .select({ id: verification.id, conta_id: verification.conta_id })
    .from(verification)
    .where(
      and(
        eq(verification.identifier, keyedHash(env, purpose)),
        eq(verification.value, keyedHash(env, [...purpose, typed])),
        gt(verification.expiresAt, sql`now()`),
      ),
    );
  return found;
}

/** Only one request gets true. */
export async function spendCode(tx: Tx, id: string): Promise<boolean> {
  return (await tx.delete(verification).where(eq(verification.id, id)).returning({ id: verification.id })).length === 1;
}

/** Something to recognize later without a code to type: who still owes the second factor, and a code already used. */
type Mark = readonly ["segundo_fator", token: string] | readonly ["codigo_usado", contaId: string, code: string];

export async function saveMark(tx: Tx, env: Env, mark: Mark, contaId: string, minutes: number): Promise<void> {
  await tx.insert(verification).values({
    identifier: keyedHash(env, mark),
    value: "",
    expiresAt: sql`now() + make_interval(mins => ${minutes})`,
    conta_id: contaId,
  });
}

/** The account the mark belongs to. */
export async function findMark(tx: Tx, env: Env, mark: Mark): Promise<string | null> {
  const [found] = await tx
    .select({ conta_id: verification.conta_id })
    .from(verification)
    .where(and(eq(verification.identifier, keyedHash(env, mark)), gt(verification.expiresAt, sql`now()`)));
  return found?.conta_id ?? null;
}

export async function dropMark(tx: Tx, env: Env, mark: Mark): Promise<void> {
  await tx.delete(verification).where(eq(verification.identifier, keyedHash(env, mark)));
}
