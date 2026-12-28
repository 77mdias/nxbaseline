import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { withDb } from "../db";
import type { ApiEnv } from "../env";
import { log } from "../log";
import { fail, requireRole } from "./access";

/** Version of the last migration this code needs, written by the build (`vite.config.ts`). */
declare const ULTIMA_MIGRATION: string;

export const saude = new Hono<ApiEnv>();

/** For the uptime monitor: never touches the database, so it does not keep it awake. */
saude.get("/vivo", requireRole("publico"), (c) => c.json({ vivo: true }));

/** False when the database is behind this code, or when the connection has another role: with the owner, no RLS holds. */
function isReady(hyperdrive: Hyperdrive, role: string): Promise<boolean> {
  return withDb(hyperdrive, async (db) => {
    const [row] = await db.execute(sql`select current_user = ${role} and migration_aplicada(${ULTIMA_MIGRATION}) as ready`);
    return row?.ready === true;
  });
}

/**
 * For the deploy. A database ahead of the code is fine: that is how it stays after a rollback. The answer is the same
 * for every problem, and only the log tells them apart.
 */
saude.get("/saude", requireRole("publico"), async (c) => {
  const ready = await Promise.all([isReady(c.env.DB_APP, "nx_app"), isReady(c.env.DB_AUTH, "nx_auth")]).catch(() => null);
  if (ready?.every(Boolean)) return c.json({ banco: true });
  log({ evento: "saude", resultado: ready ? "banco_atrasado_ou_papel_errado" : "banco_sem_resposta" });
  return fail(c, "banco_indisponivel", "Banco de dados fora do ar.");
});
