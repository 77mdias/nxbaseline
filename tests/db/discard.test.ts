import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { registros_acesso } from "@/server/db/schema";
import type { Env } from "@/server/env";
import { descarteAcesso } from "@/server/jobs/descarte-acesso";
import { asApp, asAuth, hyperdrive } from "./connection";
import { hashOf, makeAccount, owner } from "./fixtures";

it("the daily routine erases what no longer opens anything, and nothing else", async () => {
  const conta = await makeAccount("com e-mail");
  const [past, future] = [new Date(Date.now() - 1000), new Date(Date.now() + 60_000)];
  await owner`insert into session ${owner([past, future].map((expiresAt) => ({ userId: conta, token: randomUUID(), expiresAt, ipAddress: "192.0.2.7" })))}`;
  // With and without an account.
  await owner`insert into verification ${owner([past, future].flatMap((expiresAt) => [conta, null].map((conta_id) => ({ identifier: conta, value: "", expiresAt, conta_id }))))}`;
  const [old, recent] = [hashOf(randomUUID()), hashOf(randomUUID())];
  await owner`insert into tentativas_login ${owner([
    { chave_hash: old, janela_inicio: new Date(Date.now() - 25 * 3_600_000) },
    { chave_hash: recent, janela_inicio: new Date(Date.now() - 23 * 3_600_000) },
  ])}`;

  await descarteAcesso({ tipo: "rotina_global" }, { DB_AUTH: hyperdrive("nx_auth") } as Env);

  expect(await owner`select "expiresAt" from session where "userId" = ${conta}`).toEqual([{ expiresAt: future }]);
  expect(await owner`select "expiresAt" from verification where identifier = ${conta}`).toEqual([{ expiresAt: future }, { expiresAt: future }]);
  expect(await owner`select chave_hash from tentativas_login where chave_hash in (${old}, ${recent})`).toEqual([{ chave_hash: recent }]);
});

it("keeps the access log for 6 months, and the sign-in role erases nothing else in it", async () => {
  const conta = await makeAccount("com e-mail");
  const ages = ["7 months", "6 months 1 minute", "6 months -1 minute", "0 days"];
  for (const age of ages) {
    await owner`
      insert into registros_acesso (conta_id, evento, ip, quando)
      values (${conta}, 'entrada', '192.0.2.7', ((now() at time zone 'America/Sao_Paulo') - ${age}::interval) at time zone 'America/Sao_Paulo')`;
  }
  const kept = await owner`select id from registros_acesso where conta_id = ${conta} order by quando desc limit 2`;

  await descarteAcesso({ tipo: "rotina_global" }, { DB_AUTH: hyperdrive("nx_auth") } as Env);

  expect(await owner`select id from registros_acesso where conta_id = ${conta} order by quando desc`).toEqual(kept);
  await expect(asAuth({}, (tx) => tx.delete(registros_acesso))).rejects.toMatchObject({ cause: { code: "42501" } });
  await expect(asApp({}, (tx) => tx.execute(sql`select descartar_registros_acesso()`))).rejects.toMatchObject({ cause: { code: "42501" } });
});

it("does not let the time zone of who calls bring the end of the 6 months forward", async () => {
  const conta = await makeAccount("com e-mail");
  await owner`insert into registros_acesso (conta_id, evento, quando) values (${conta}, 'entrada', now() - interval '6 months' + interval '2 minutes')`;
  for (const zone of ["Pacific/Kiritimati", "Etc/GMT+12"]) {
    await asAuth({}, async (tx) => {
      await tx.execute(sql`select set_config('timezone', ${zone}, true)`);
      await tx.execute(sql`select descartar_registros_acesso()`);
    });
  }
  expect(await owner`select from registros_acesso where conta_id = ${conta}`).toHaveLength(1);
});
