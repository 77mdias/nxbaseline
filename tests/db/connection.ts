import postgres from "postgres";

export const ownerUrl = process.env.DATABASE_URL_OWNER ?? "";
if (!ownerUrl) throw new Error("DATABASE_URL_OWNER is not set: run through ./wt-run.sh");

export type Sql = postgres.TransactionSql;

/** Runs in a transaction that is always undone, so tests may create tables and roles freely. */
export async function sandbox(run: (sql: Sql) => Promise<void>): Promise<void> {
  const client = postgres(ownerUrl, { max: 1, onnotice: () => {} });
  const undo = new Error("undo");
  try {
    await client.begin(async (sql) => {
      await run(sql);
      throw undo;
    });
  } catch (error) {
    if (error !== undo) throw error;
  } finally {
    await client.end();
  }
}
