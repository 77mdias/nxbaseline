import type { Task } from "./queues/task";

/** Bindings declared in `wrangler.jsonc`. */
export interface Env {
  ASSETS: Fetcher;
  /** Role `nx_app`: everything that belongs to an arena. */
  DB_APP: Hyperdrive;
  /** Role `nx_auth`: sign-in tables. */
  DB_AUTH: Hyperdrive;
  TAREFAS: Queue<Task>;
  /** In the app, writes to whoever the code says. In the landing (`wrangler.site.jsonc`), only to the recipient set there. */
  EMAIL?: SendEmail;
  /** 30 requests per minute for each address, on the routes that sign someone in. Not exact, like the two below. */
  ENTRY_LIMIT_IP: RateLimit;
  /** Signs the sessions. */
  BETTER_AUTH_SECRET: string;
  /** Key of the hashes in `tentativas_login`. */
  CHAVE_HASH_V1: string;
  /** Where people open the app, for the links in messages: scheme and host, with no slash at the end. */
  APP_URL: string;
  /** The same, for the Nexa panel. */
  NEXA_URL: string;
  /** Missing in development. */
  AMBIENTE?: "homologacao" | "producao";
  /** Only in staging: the addresses that may get e-mail, separated by commas. */
  EMAIL_PERMITIDOS?: string;
  /** Which published version this is. */
  VERSAO?: WorkerVersionMetadata;
  /** Where development e-mails go. Only compose.yaml fills it in. */
  MAILPIT_URL?: string;
  /** Only the landing has the next two. */
  /** 5 requests per minute for each address. */
  DEMO_LIMIT_IP?: RateLimit;
  /** 20 requests per minute from everyone. Cloudflare counts both limits by location, and not exactly. */
  DEMO_LIMIT_TOTAL?: RateLimit;
}

export type ApiEnv = { Bindings: Env };
