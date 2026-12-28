import type { Env } from "../env";
import { runArenaRoutine, runGlobalRoutine } from "../jobs";
import { log } from "../log";
import { assinatura } from "./assinatura";
import { avisoGestor } from "./aviso-gestor";
import { cobranca } from "./cobranca";
import type { Task, TaskHandler } from "./task";

/** Every task of the queue, already registered: each one is built in its own file. */
const handlers = new Map<string, TaskHandler>([
  ["cobranca", cobranca],
  ["assinatura", assinatura],
  ["aviso_gestor", avisoGestor],
  ["rotina_arena", runArenaRoutine],
  ["rotina_global", runGlobalRoutine],
]);

/** Settles message by message, so one failure does not repeat the ones that worked. */
export async function consumeTasks(batch: MessageBatch<Task>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    // A message without body must fail like any other, not stop the batch.
    const task = message.body ?? { tipo: "vazia" };
    const startedAt = Date.now();
    let resultado = "ok";
    try {
      const handler = handlers.get(task.tipo);
      if (!handler) throw new Error("unknown task");
      await handler(task, env);
      message.ack();
    } catch {
      resultado = "falhou";
      message.retry();
    }
    log({
      evento: "tarefa",
      codigo: task.tipo,
      evento_id: message.id,
      arena_id: task.arena_id,
      duracao_ms: Date.now() - startedAt,
      resultado,
    });
  }
}
