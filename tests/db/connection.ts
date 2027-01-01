import { sql } from "drizzle-orm";
import postgres from "postgres";
import { inject } from "vitest";
import { type DbContext, type Tx, withContext, withDb } from "@/server/db";

/** Database of this run (`setup.ts`). The owner is a superuser, whom no RLS stops: it only prepares and checks. */
export const ownerUrl = inject("ownerUrl");

export type Sql = postgres.TransactionSql;

/** Runs in a transaction that is always undone, so tests may create tables and roles freely. */
export async function sandbox(run: (sql: Sql) => Promise<void>): Promise<void> {
  const client = postgres(ownerUrl, { max: 1, onnotice: () => {} });
  const undo = new Error("undo");
  try {
    await client.begin(async (tx) => {
      await run(tx);
      throw undo;
    });
  } catch (error) {
    if (error !== undo) throw error;
  } finally {
    await client.end();
  }
}

/** The address the app uses, with the same role as in production. `settings` are the ones of the triggers in `setup.ts`. */
export function hyperdrive(role: "nx_app" | "nx_auth", settings: Record<string, string> = {}): { connectionString: string } {
  const url = new URL(ownerUrl);
  url.username = role;
  url.password = role;
  for (const [name, value] of Object.entries(settings)) url.searchParams.set(name, value);
  return { connectionString: url.href };
}

type Run<T> = (tx: Tx) => Promise<T>;

export const asApp = <T>(context: DbContext, run: Run<T>) =>
  withDb(hyperdrive("nx_app"), (db) => withContext(db, context, run));

export const asAuth = <T>(context: DbContext, run: Run<T>) =>
  withDb(hyperdrive("nx_auth"), (db) => withContext(db, context, run));

/** The Nexa panel: the sign-in connection takes the other role for the rest of the transaction. */
export const asNexa = <T>(contaId: string | undefined, run: Run<T>) =>
  asAuth({ contaId }, async (tx) => {
    await tx.execute(sql`set local role nx_nexa`);
    return run(tx);
  });
