import postgres from "postgres";
import type { TestProject } from "vitest/node";
import { openRoles } from "../../db/seed/index.ts";
import { createDatabase, dbmate, dropDatabase } from "./scratch.ts";

declare module "vitest" {
  export interface ProvidedContext {
    ownerUrl: string;
  }
}

/** One database for each run, with the real migrations, so tests may save rows and never touch development data. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const name = `nx_teste_${process.pid}`;
  const url = await createDatabase(name);
  const owner = postgres(url, { max: 1 });
  try {
    dbmate("db:migrate", url);
    await openRoles(owner);
  } catch (error) {
    await owner.end();
    await dropDatabase(name);
    throw error;
  }
  await owner.end();
  project.provide("ownerUrl", url);
  return () => dropDatabase(name);
}
