import type { Env } from "../env";

/** A message carries ids only, never personal data, and serves one arena at most. */
export type Task = {
  tipo: string;
  arena_id?: string;
  id?: string;
  /** The person of the arena who gets a message. */
  para?: string;
};

export type TaskHandler = (task: Task, env: Env) => Promise<void>;
