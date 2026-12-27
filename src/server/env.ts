import type { Task } from "./queues/task";

/** Bindings declared in `wrangler.jsonc`. */
export interface Env {
  ASSETS: Fetcher;
  /** Role `nx_app`: everything that belongs to an arena. */
  DB_APP: Hyperdrive;
  /** Role `nx_auth`: sign-in tables. */
  DB_AUTH: Hyperdrive;
  TAREFAS: Queue<Task>;
}

export type ApiEnv = { Bindings: Env };
