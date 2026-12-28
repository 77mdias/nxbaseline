import type { Env } from "../env";

// Until these names are declared in `src/server/env.ts`.
declare module "../env" {
  interface Env {
    BETTER_AUTH_SECRET?: string;
    CHAVE_HASH_V1?: string;
    ENTRY_LIMIT_IP?: RateLimit;
  }
}

export type { Env };
