import type { Env } from "../env";

/** A message carries ids only, never personal data, and serves one arena at most. */
export type Task = { tipo: string; arena_id?: string; id?: string };

export type TaskHandler = (task: Task, env: Env) => Promise<void>;
