import { withContext, withDb } from "../db";
import { arenas } from "../db/schema";
import { sendEmailTo } from "../email";
import type { Env } from "../env";
import { managersOf, whoMadeManager } from "../services/acesso/equipe";
import { newManagerNotice, youAreManager } from "../services/acesso/mensagens";
import type { TaskHandler } from "./task";

/**
 * Tells the new manager and the others, one message for each, so that a failure repeats only its own. Call it after the
 * change is saved. `menos` is who made the change, and does not need to be told.
 */
export async function notifyManagers(env: Env, arenaId: string, novo: string, menos?: string): Promise<void> {
  const managers = await withDb(env.DB_APP, (db) => withContext(db, { arenaId, readOnly: true }, managersOf));
  const messages = managers.filter(({ pessoa_id }) => pessoa_id !== menos).map(({ pessoa_id: para }) => ({ body: { tipo: "aviso_gestor", arena_id: arenaId, id: novo, para } }));
  if (messages.length > 0) await env.TAREFAS.sendBatch(messages);
}

/** The queue only has ids. Names and addresses are read now, so whoever is no longer a manager gets nothing. */
export const avisoGestor: TaskHandler = async ({ arena_id: arenaId, id, para }, env) => {
  if (!arenaId || !id || !para) throw new Error("incomplete task");
  const found = await withDb(env.DB_APP, (db) =>
    withContext(db, { arenaId, readOnly: true }, async (tx) => {
      const managers = await managersOf(tx);
      const [arena] = await tx.select({ nome: arenas.nome }).from(arenas);
      return { arena: arena?.nome ?? "", novo: managers.find((each) => each.pessoa_id === id), para: managers.find((each) => each.pessoa_id === para), por: await whoMadeManager(tx, id) };
    }),
  );
  if (!found.novo || !found.para) return;
  const about = { arena: found.arena, nome: found.novo.nome, email: found.novo.email, por: found.por };
  await sendEmailTo(env, { to: found.para.email, ...(id === para ? youAreManager(about) : newManagerNotice(about)) });
};
