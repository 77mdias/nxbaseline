import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export type Db = PostgresJsDatabase;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * One client per request: workerd forbids sharing a socket between requests, and Hyperdrive keeps
 * the real pool. `postgres` stays at 3.4.9 because 4.x hangs on parallel queries over Hyperdrive.
 */
export async function withDb<T>(
  hyperdrive: Pick<Hyperdrive, "connectionString">,
  run: (db: Db) => Promise<T>,
): Promise<T> {
  const client = postgres(hyperdrive.connectionString, {
    max: 5,
    fetch_types: false,
    connect_timeout: 10,
    onnotice: () => {},
  });
  try {
    return await run(drizzle({ client }));
  } finally {
    await client.end({ timeout: 5 });
  }
}

export type DbContext = { arenaId?: string; contaId?: string; readOnly?: boolean };

/**
 * Runs `run` in a transaction that knows which arena and account it serves. The settings are local
 * to the transaction, so the next request on the same pooled connection never inherits them.
 * A missing id becomes an empty string: policies must read it with `nullif(current_setting(…, true), '')`.
 */
export function withContext<T>(db: Db, context: DbContext, run: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(
    async (tx) => {
      await tx.execute(sql`
        select set_config('app.arena_id', ${context.arenaId ?? ""}, true),
               set_config('app.conta_id', ${context.contaId ?? ""}, true)
      `);
      return run(tx);
    },
    { accessMode: context.readOnly ? "read only" : "read write" },
  );
}
