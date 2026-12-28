import type { Env } from "../env";
import type { Task, TaskHandler } from "../queues/task";
import { conferencia } from "./conferencia";
import { descarteAcesso } from "./descarte-acesso";
import { descarteDemo } from "./descarte-demo";
import { regua } from "./regua";
import { trancamento } from "./trancamento";

/** Steps of the daily routine, already registered. A step may run twice: the queue retries the message. */
const arenaSteps: TaskHandler[] = [trancamento, conferencia, regua];
const globalSteps: TaskHandler[] = [descarteDemo, descarteAcesso];

/** One broken step does not hold back the others; the message still fails, so the queue retries it. */
async function runSteps(steps: TaskHandler[], task: Task, env: Env): Promise<void> {
  const errors: unknown[] = [];
  for (const step of steps) {
    try {
      await step(task, env);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, "routine failed");
}

export const runArenaRoutine: TaskHandler = (task, env) => runSteps(arenaSteps, task, env);
export const runGlobalRoutine: TaskHandler = (task, env) => runSteps(globalSteps, task, env);

/** Called by the cron. The work itself runs in the queue, which retries what fails. */
export async function startDailyRoutine(env: Env): Promise<void> {
  // shortcut: no `arenas` table yet; when it exists, also send one `rotina_arena` per arena.
  await env.TAREFAS.send({ tipo: "rotina_global" });
}
