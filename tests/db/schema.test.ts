import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins/two-factor";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import { asAuth } from "./connection";
import { makeAccount, owner } from "./fixtures";

type Column = { type: string; required: boolean; hasDefault: boolean; list?: string[] };

const byName = <T>(entries: (readonly [string, T])[]) => Object.fromEntries(entries.toSorted(([a], [b]) => (a < b ? -1 : 1)));

it("the Drizzle schema has the tables, columns and closed lists of the migrations", async () => {
  const columns = await owner<(Column & { name: string; check: string | null })[]>`
    select c.relname || '.' || a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
           a.attnotnull as required, a.atthasdef as "hasDefault",
           -- A closed list is the check of one text column that compares it with an array.
           (select pg_get_constraintdef(k.oid) from pg_constraint k
            where k.conrelid = c.oid and k.contype = 'c' and k.conkey = array[a.attnum]
              and pg_get_constraintdef(k.oid) like '%= ANY (ARRAY[%') as check
    from pg_attribute a join pg_class c on c.oid = a.attrelid
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'schema_migrations'
      and a.attnum > 0 and not a.attisdropped`;
  const inDatabase = columns.map(({ name, check, ...column }) => {
    const list = check ? [...check.matchAll(/'([^']*)'::text/g)].map(([, value]) => value ?? "") : undefined;
    return [name, list ? { ...column, list: list.toSorted() } : column] as const;
  });

  const inDrizzle = Object.values(schema).filter((value) => is(value, PgTable)).flatMap((table) => {
    const config = getTableConfig(table);
    return config.columns.map((column) => {
      const facts: Column = { type: column.getSQLType(), required: column.notNull, hasDefault: column.hasDefault };
      if (column.enumValues?.length) facts.list = column.enumValues.toSorted();
      return [`${config.name}.${column.name}`, facts] as const;
    });
  });

  expect(byName(inDrizzle)).toEqual(byName(inDatabase));
});

it("fits the installed Better Auth, as nx_auth, inside a transaction of ours", async () => {
  const email = `${randomUUID()}@exemplo.example`;
  const nexa = await makeAccount("com e-mail");
  await owner`update "user" set admin_nexa = true where id = ${nexa}`;
  const undo = new Error("undo");
  const work = asAuth({}, async (tx) => {
    const auth = betterAuth({
      baseURL: "http://localhost",
      secret: "only-for-this-test-only-for-this-test",
      database: drizzleAdapter(tx, { provider: "pg", schema }),
      advanced: { database: { generateId: "uuid" } },
      emailAndPassword: { enabled: true },
      plugins: [twoFactor()],
      telemetry: { enabled: false },
    });
    const password = randomUUID();
    const { headers } = await auth.api.signUpEmail({ body: { email, password, name: "" }, returnHeaders: true });
    const cookie = headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.user).toMatchObject({ email, emailVerified: false, name: "" });
    const enabled = await auth.api.enableTwoFactor({ body: { password }, headers: new Headers({ cookie }) });
    expect(enabled).toMatchObject({ totpURI: expect.stringContaining("otpauth://") });

    // A Nexa account goes on working: only the mark itself is out of reach.
    const { internalAdapter } = await auth.$context;
    expect(await internalAdapter.updateUser(nexa, { twoFactorEnabled: true })).toMatchObject({ id: nexa, twoFactorEnabled: true });
    throw undo;
  });
  await expect(work).rejects.toBe(undo);
  // What Better Auth saved went away with our transaction: accepting an invite can be all or nothing.
  expect(await owner`select from "user" where email = ${email}`).toHaveLength(0);
});
