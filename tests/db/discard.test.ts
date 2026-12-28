import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { Env } from "@/server/env";
import { descarteAcesso } from "@/server/jobs/descarte-acesso";
import { hyperdrive } from "./connection";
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
