import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { withDb } from "../db";
import { canSendEmail } from "../email";
import type { ApiEnv, Env } from "../env";
import { log } from "../log";
import { fail, requireRole } from "./access";

/** The migrations this code needs, separated by commas. The build writes them (`vite.config.ts`). */
declare const MIGRATIONS: string;

export const saude = new Hono<ApiEnv>();

/** For the uptime monitor: never touches the database, so it does not keep it awake. */
saude.get("/vivo", requireRole("publico"), (c) => c.json({ vivo: true }));

/** False when the database is behind this code, or when the connection has another role: with the owner, no RLS holds. */
function isReady(hyperdrive: Hyperdrive, role: string): Promise<boolean> {
  return withDb(hyperdrive, async (db) => {
    const [row] = await db.execute(sql`select current_user = ${role} and tem_migrations(string_to_array(${MIGRATIONS}, ',')) as ready`);
    return row?.ready === true;
  });
}

async function problemOf(env: Env, version: string | undefined): Promise<string | undefined> {
  if (version !== undefined && version !== env.VERSAO?.id) return "outra_versao";
  if (!canSendEmail(env)) return "sem_lista_de_email";
  const ready = await Promise.all([isReady(env.DB_APP, "nx_app"), isReady(env.DB_AUTH, "nx_auth")]).catch(() => null);
  if (!ready) return "banco_sem_resposta";
  return ready.every(Boolean) ? undefined : "banco_atrasado_ou_papel_errado";
}

/**
 * For the deploy. A database ahead of the code is fine: that is how it stays after a rollback. The answer is the same
 * for every problem, and only the log tells them apart. For more than 30 seconds after a deploy the version before may
 * still answer, so whoever asks can name the version in `X-Versao`: another one says no, without telling its own.
 */
saude.get("/saude", requireRole("publico"), async (c) => {
  const problem = await problemOf(c.env, c.req.header("X-Versao"));
  if (!problem) return c.json({ banco: true });
  log({ evento: "saude", resultado: problem });
  return fail(c, "banco_indisponivel", "Banco de dados fora do ar.");
});
