import { execFileSync } from "node:child_process";
import postgres from "postgres";
import { assertLocal } from "../../db/seed/index.ts";

/** The server where the tests create their own databases. Never a distant one. */
function serverUrl(): string {
  const url = process.env.DATABASE_URL_OWNER;
  if (!url) throw new Error("DATABASE_URL_OWNER is not set: run through ./wt-run.sh");
  assertLocal(url);
  return url;
}

async function onServer(run: (sql: postgres.Sql) => Promise<unknown>): Promise<void> {
  const client = postgres(serverUrl(), { max: 1, onnotice: () => {} });
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

/** Creates an empty database and returns its address. */
export async function createDatabase(name: string): Promise<string> {
  await onServer((sql) => sql`create database ${sql(name)}`);
  const url = new URL(serverUrl());
  url.pathname = `/${name}`;
  return url.href;
}

export const dropDatabase = (name: string) => onServer((sql) => sql`drop database if exists ${sql(name)} with (force)`);

/** The same commands people run, on another database. */
export function dbmate(command: "db:migrate" | "db:rollback", url: string): void {
  execFileSync("pnpm", [command], { env: { ...process.env, DATABASE_URL_OWNER: url }, stdio: "pipe" });
}
