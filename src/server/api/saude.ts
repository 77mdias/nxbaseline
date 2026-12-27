import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { withDb } from "../db";
import type { ApiEnv } from "../env";
import { fail, requireRole } from "./access";

export const saude = new Hono<ApiEnv>();

/** For the uptime monitor: never touches the database, so it does not keep it awake. */
saude.get("/vivo", requireRole("publico"), (c) => c.json({ vivo: true }));

saude.get("/saude", requireRole("publico"), async (c) => {
  try {
    await withDb(c.env.DB_APP, (db) => db.execute(sql`select 1`));
    return c.json({ banco: true });
  } catch {
    return fail(c, "banco_indisponivel", "Banco de dados fora do ar.");
  }
});
