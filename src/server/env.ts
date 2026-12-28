import type { Task } from "./queues/task";

/** Bindings declared in `wrangler.jsonc`. */
export interface Env {
  ASSETS: Fetcher;
  /** Role `nx_app`: everything that belongs to an arena. */
  DB_APP: Hyperdrive;
  /** Role `nx_auth`: sign-in tables. */
  DB_AUTH: Hyperdrive;
  TAREFAS: Queue<Task>;
  /** Only the landing (`wrangler.site.jsonc`) has the next three. The recipient is set in the binding. */
  EMAIL?: SendEmail;
  /** 5 requests per minute for each address. */
  DEMO_LIMIT_IP?: RateLimit;
  /** 20 requests per minute from everyone. Cloudflare counts both limits by location, and not exactly. */
  DEMO_LIMIT_TOTAL?: RateLimit;
}

export type ApiEnv = { Bindings: Env };
