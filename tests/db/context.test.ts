import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { type Tx, withContext, withDb } from "@/server/db";
import { ownerUrl } from "./connection";

const hyperdrive = { connectionString: ownerUrl };

type Row = { arena: string | null; conta: string | null; pid: number };

async function read(tx: Pick<Tx, "execute">): Promise<Row | undefined> {
  const rows = await tx.execute<Row>(sql`
    select nullif(current_setting('app.arena_id', true), '') as arena,
           nullif(current_setting('app.conta_id', true), '') as conta,
           pg_backend_pid() as pid
  `);
  return rows[0];
}

it("gives the context to the transaction and leaves nothing behind on the same connection", async () => {
  await withDb({ connectionString: ownerUrl }, async (db) => {
    const inside = await withContext(db, { arenaId: "arena-a", contaId: "conta-1" }, read);
    expect(inside).toMatchObject({ arena: "arena-a", conta: "conta-1" });

    const other = await withContext(db, { arenaId: "arena-b" }, read);
    expect(other).toMatchObject({ arena: "arena-b", conta: null });

    const outside = await read(db);
    expect(outside).toMatchObject({ arena: null, conta: null });
    expect(new Set([inside?.pid, other?.pid, outside?.pid]).size).toBe(1);
  });
});

it("keeps simultaneous contexts apart", async () => {
  await withDb(hyperdrive, async (db) => {
    const arenas = Array.from({ length: 12 }, (_, index) => `arena-${index}`);
    const rows = await Promise.all(arenas.map((arenaId) => withContext(db, { arenaId }, read)));
    expect(rows.map((row) => row?.arena)).toEqual(arenas);
  });
});

it("refuses writes in a read-only context", async () => {
  await withDb(hyperdrive, async (db) => {
    const write = withContext(db, { readOnly: true }, (tx) => tx.execute(sql`create table public.nunca (id int)`));
    await expect(write).rejects.toMatchObject({ cause: { code: "25006" } });
  });
});

it("undoes everything when the work fails", async () => {
  await withDb(hyperdrive, async (db) => {
    const work = withContext(db, {}, async (tx) => {
      await tx.execute(sql`create table public.nunca (id int)`);
      throw new Error("stop");
    });
    await expect(work).rejects.toThrow("stop");
    const [row] = await db.execute<{ found: string | null }>(sql`select to_regclass('public.nunca')::text as found`);
    expect(row?.found).toBeNull();
  });
});
