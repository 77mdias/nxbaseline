import { lte, sql } from "drizzle-orm";
import { withDb } from "../db";
import { session, tentativas_login, verification } from "../db/schema";
import type { TaskHandler } from "../queues/task";

/**
 * What no longer opens anything: ended sessions, which keep an address, old codes, and counts of the day before. And the
 * access log, after the time the law asks to keep it.
 */
export const descarteAcesso: TaskHandler = (_task, env) =>
  withDb(env.DB_AUTH, async (db) => {
    await db.delete(session).where(lte(session.expiresAt, sql`now()`));
    await db.delete(verification).where(lte(verification.expiresAt, sql`now()`));
    await db.delete(tentativas_login).where(lte(tentativas_login.janela_inicio, sql`now() - interval '24 hours'`));
    await db.execute(sql`select descartar_registros_acesso()`);
  });
