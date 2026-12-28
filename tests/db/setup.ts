import postgres from "postgres";
import type { TestProject } from "vitest/node";
import { openRoles } from "../../db/seed/index.ts";
import { createDatabase, dbmate, dropDatabase } from "./scratch.ts";

declare module "vitest" {
  export interface ProvidedContext {
    ownerUrl: string;
  }
}

/**
 * Lets a test break one write, to prove that everything else goes away with it. A connection that sets `teste.falhar` to
 * `session:INSERT` fails right after that write, and with `session:DELETE:<id>`, only on that row. `commit` waits for the
 * end. `teste.esperar` stops there instead, with everything it holds, until the test lets go of the lock `teste.trava`. It
 * only exists in the database of the tests, and does nothing while the settings are empty.
 */
const FAILURES = `
  create schema teste;
  create function teste.falhar() returns trigger language plpgsql as $$
  declare
    escrita text := tg_table_name || ':' || tg_op;
    linha jsonb := to_jsonb(coalesce(new, old));
  begin
    if current_setting('teste.falhar', true) in (escrita, escrita || ':' || coalesce(linha ->> 'id', ''), tg_argv[0]) then
      raise exception 'falha de teste em %', escrita;
    end if;
    if current_setting('teste.esperar', true) = escrita then
      perform pg_advisory_xact_lock_shared(current_setting('teste.trava')::bigint);
    end if;
    return null;
  end $$;
  do $$
  declare
    tabela text;
  begin
    foreach tabela in array array['user', 'account', 'session', 'verification', 'registros_acesso', 'vinculos',
                                  'logins_telefone', 'aceites', 'auditoria', 'convites', 'registros_nexa'] loop
      execute format('create trigger teste_falhar after insert or update or delete on %I for each row execute function teste.falhar()', tabela);
    end loop;
  end $$;
  create constraint trigger teste_falhar_no_fim after insert on session deferrable initially deferred
    for each row execute function teste.falhar('commit');
`;

/** One database for each run, with the real migrations, so tests may save rows and never touch development data. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const name = `nx_teste_${process.pid}`;
  const url = await createDatabase(name);
  const owner = postgres(url, { max: 1 });
  try {
    dbmate("db:migrate", url);
    await openRoles(owner);
    await owner.unsafe(FAILURES);
  } catch (error) {
    await owner.end();
    await dropDatabase(name);
    throw error;
  }
  await owner.end();
  project.provide("ownerUrl", url);
  return () => dropDatabase(name);
}
